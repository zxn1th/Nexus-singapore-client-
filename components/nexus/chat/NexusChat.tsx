"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { safeReturnPath } from "@/lib/auth/types";
import { History, Loader2, Mic, Plus, Send, ShieldCheck } from "lucide-react";
import NexusMarkdownRenderer from "@/components/nexus/NexusMarkdownRenderer";

interface ChatArtifact {
  name: string;
  url?: string;
  content?: string;
}

interface ReplyActions {
  navigationRoute?: string;
  artifacts?: ChatArtifact[];
  requiresApproval?: boolean;
}

function replyActions(value: unknown): ReplyActions {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object") return {};
  const { navigationRoute, artifacts, requiresApproval } = value as ReplyActions;
  return {
    navigationRoute: typeof navigationRoute === "string" &&
      /^\/app(?:\/|$)/.test(navigationRoute) && safeReturnPath(navigationRoute) === navigationRoute
      ? navigationRoute : undefined,
    requiresApproval: requiresApproval === true,
    artifacts: Array.isArray(artifacts) ? artifacts.filter(file =>
      typeof file?.name === "string" && file.name &&
      (typeof file.content === "string" || (typeof file.url === "string" && /^\/artifacts\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(file.url)))
    ) : [],
  };
}

function ArtifactDownload({ file }: { file: ChatArtifact }) {
  // A stored file has an authenticated download route. Other workflows return the bytes inline.
  const localFile = file.url && /^\/artifacts\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(file.url);
  const download = () => {
    const url = URL.createObjectURL(new Blob([file.content ?? ""], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const label = "Download " + file.name;
  return localFile
    ? <a href={file.url} download={file.name}>{label}</a>
    : <button type="button" onClick={download} style={iconButton}>{label}</button>;
}

interface ChatMessage extends ReplyActions {
  structuredData?: string | null;
  id: string;
  role: "USER" | "NEXUS" | "AGENT" | string;
  content: string;
  createdAt: string;
}

interface ConversationSummary {
  id: string;
  title: string | null;
  updatedAt: string;
}

const MAX_MESSAGE = 2000;
const LAST_CHAT_KEY = (ws: string) => `nexus.chat.last.${ws}`;

function readLastChat(workspaceId: string): string | null {
  try {
    return window.localStorage.getItem(LAST_CHAT_KEY(workspaceId));
  } catch {
    return null;
  }
}

function writeLastChat(workspaceId: string, id: string | null) {
  try {
    if (id) window.localStorage.setItem(LAST_CHAT_KEY(workspaceId), id);
    else window.localStorage.removeItem(LAST_CHAT_KEY(workspaceId));
  } catch {
    // Remembering the last chat is only a convenience.
  }
}

function whenText(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString("en-SG", { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString("en-SG", { day: "numeric", month: "short" });
}

export default function NexusChat({ workspaceId, compact = false }: { workspaceId: string; compact?: boolean }) {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [history, setHistory] = useState<ConversationSummary[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceTip, setVoiceTip] = useState(false);
  const [failedMessage, setFailedMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const openingChat = useRef<AbortController | null>(null);
  const [loadingChat, setLoadingChat] = useState(false);

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/nexus/conversations?workspaceId=${encodeURIComponent(workspaceId)}`, { signal });
      if (!res.ok) return;
      const data = (await res.json()) as { conversations: ConversationSummary[] };
      if (!signal?.aborted) setHistory(data.conversations || []);
    } catch {
      // The list is optional; the chat still works without it.
    }
  }, [workspaceId]);

  const openChat = useCallback(
    async (id: string) => {
      openingChat.current?.abort();
      const controller = new AbortController();
      openingChat.current = controller;
      setLoadingChat(true);
      setError(null);
      try {
        const res = await fetch(`/api/nexus/conversations/${encodeURIComponent(id)}`, { signal: controller.signal });
        if (!res.ok) throw new Error("That chat could not be opened.");
        const data = (await res.json()) as { conversation: { id: string; messages: ChatMessage[] } };
        if (controller.signal.aborted) return;
        setConversationId(data.conversation.id);
        setMessages(data.conversation.messages.map(message => ({
          ...message, ...replyActions(message.structuredData),
        })));
        setFailedMessage(null);
        writeLastChat(workspaceId, data.conversation.id);
        setShowHistory(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        writeLastChat(workspaceId, null);
        setError(err instanceof Error ? err.message : "That chat could not be opened.");
      } finally {
        if (openingChat.current === controller) {
          openingChat.current = null;
          setLoadingChat(false);
        }
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    // Load past chats and reopen the last one once the panel mounts (async, after paint).
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadHistory(controller.signal);
      const last = readLastChat(workspaceId);
      if (last) void openChat(last);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      openingChat.current?.abort();
      openingChat.current = null;
    };
  }, [workspaceId, loadHistory, openChat]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  const newChat = () => {
    openingChat.current?.abort();
    openingChat.current = null;
    setLoadingChat(false);
    setConversationId(null);
    setMessages([]);
    setError(null);
    setFailedMessage(null);
    setShowHistory(false);
    writeLastChat(workspaceId, null);
    inputRef.current?.focus();
  };

  const send = async (retry?: string) => {
    const message = (retry ?? text).trim().slice(0, MAX_MESSAGE);
    if (!message || busy || loadingChat) return;
    if (!retry || text === retry) setText("");
    setError(null);
    setFailedMessage(null);
    setBusy(true);
    const mine: ChatMessage = { id: `local-${Date.now()}`, role: "USER", content: message, createdAt: new Date().toISOString() };
    setMessages((all) => [...all, mine]);
    try {
      const res = await fetch("/api/nexus/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contextType: "WORKSPACE", workspaceId, conversationId: conversationId || undefined, message }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        conversationId?: string;
        result?: ReplyActions & { content?: string; summary?: string; status?: string };
      };
      if (!res.ok || !data?.result) throw new Error(data?.error || "NEXUS could not answer. Please try again.");
      const reply = String(data?.result?.content || data?.result?.summary || "Done.").trim();
      const id = String(data?.conversationId || conversationId || "");
      if (id) {
        setConversationId(id);
        writeLastChat(workspaceId, id);
      }
      const actions = replyActions(data.result);
      setMessages((all) => [...all, {
        id: `reply-${Date.now()}`, role: "NEXUS", content: reply, createdAt: new Date().toISOString(), ...actions,
      }]);
      void loadHistory();
      if (actions.navigationRoute && data.result.status === "COMPLETED" && !actions.requiresApproval) {
        window.location.assign(actions.navigationRoute);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "NEXUS could not answer. Please try again.");
      setFailedMessage(message);
      setText(current => current || message);
      setMessages((all) => all.filter((m) => m.id !== mine.id));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const pad = compact ? "12px" : "18px";

  return (
    <div className={`nexus-chat ${compact ? "compact" : ""}`}>
      <header className="nexus-chat-header">
        <h1>Chat with NEXUS</h1>
        <button type="button" onClick={() => setShowHistory((v) => !v)} style={iconButton} aria-expanded={showHistory} aria-label="Past chats" title="Past chats">
          <History size={15} />
        </button>
        <button type="button" onClick={newChat} disabled={busy} style={{ ...iconButton, gap: "5px", padding: "5px 9px" }} title="New chat">
          <Plus size={14} /> New chat
        </button>
      </header>

      {showHistory && (
        <div style={{ borderBottom: "1px solid rgba(255,255,255,0.08)", maxHeight: "40%", overflowY: "auto", padding: `6px ${pad}` }}>
          {history.length === 0 && <p style={{ fontSize: "12px", color: "#94a3b8", margin: "6px 0" }}>No past chats yet.</p>}
          {history.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void openChat(c.id)}
              disabled={busy}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "8px",
                width: "100%",
                textAlign: "left",
                padding: "7px 8px",
                borderRadius: "7px",
                border: 0,
                cursor: "pointer",
                fontSize: "13px",
                color: "#e2e8f0",
                background: c.id === conversationId ? "rgba(78,205,196,0.12)" : "transparent",
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title || "Chat"}</span>
              <span style={{ color: "#64748b", fontSize: "11px", flexShrink: 0 }}>{whenText(c.updatedAt)}</span>
            </button>
          ))}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: pad, display: "flex", flexDirection: "column", gap: "12px" }}>
        {loadingChat && <p className="nexus-chat-loading" role="status">Opening chat…</p>}
        {messages.length === 0 && !busy && !loadingChat && (
          <div style={{ color: "#94a3b8", fontSize: "13px", lineHeight: 1.6, marginTop: "8px" }}>
            Ask NEXUS anything, the same way you would ask a person. For example:
            <ul style={{ margin: "8px 0 0", paddingLeft: "18px" }}>
              {["How do I connect Gmail?","Add eggs to my shopping list", "Who hasn't paid me yet?", "Help me write a reply to this email: (paste it)"].map((q) => (
                <li key={q}>
                  <button type="button" onClick={() => setText(q)} style={{ background: "none", border: 0, padding: 0, color: "#4ecdc4", cursor: "pointer", fontSize: "13px", textAlign: "left" }}>
                    {q}
                  </button>
                </li>
              ))}
            </ul>
            <p style={{ margin: "10px 0 0", fontSize: "12px" }}>NEXUS can use your messages, enabled workspace memory, and data from files and connected tools the agent can access.</p>
          </div>
        )}
        {messages.map((m) =>
          m.role === "USER" ? (
            <div key={m.id} style={{ alignSelf: "flex-end", maxWidth: "85%", background: "#1e293b", borderRadius: "12px 12px 2px 12px", padding: "8px 12px", fontSize: "13px", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>
              {m.content}
            </div>
          ) : (
            <div key={m.id} style={{ alignSelf: "flex-start", maxWidth: "100%", fontSize: "13px", lineHeight: 1.55 }}>
              <NexusMarkdownRenderer content={m.content} workspaceId={workspaceId} runId={conversationId || "chat"} />
              <div style={{ display: "grid", gap: 6, color: "#4ecdc4", overflowWrap: "anywhere" }}>
                {m.navigationRoute && <Link href={m.navigationRoute}>
                  {m.navigationRoute.endsWith("/ai") ? "Open AI settings" : "Open " + m.navigationRoute}
                </Link>}
                {m.artifacts?.map((file, index) => <ArtifactDownload key={index} file={file} />)}
                {m.requiresApproval && (
                  <Link href={`/app/w/${workspaceId}/approvals`} style={{ color: "#fbbf24" }}>
                    <ShieldCheck size={13} /> Review in Approvals
                  </Link>
                )}
              </div>
            </div>
          )
        )}
        {busy && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#94a3b8", fontSize: "13px" }}>
            <Loader2 size={14} className="spin-fast" /> NEXUS is working on it...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && <div role="alert" style={{ color: "#f87171", fontSize: "12px", padding: `0 ${pad} 6px` }}>
        {error} {failedMessage && (
          <button style={iconButton} type="button" disabled={busy || loadingChat} onClick={() => void send(failedMessage)}>
            Retry failed message
          </button>
        )}
      </div>}
      {voiceTip && (
        <div style={{ color: "#cbd5e1", fontSize: "12px", padding: `0 ${pad} 6px`, lineHeight: 1.5 }}>
          Use your keyboard’s dictation control to speak. On Windows, press Windows + H.
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        style={{ display: "flex", alignItems: "flex-end", gap: "8px", padding: `10px ${pad}`, borderTop: "1px solid rgba(255,255,255,0.08)" }}
      >
        <textarea
          ref={inputRef}
          value={text}
          maxLength={MAX_MESSAGE}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              void send();
            }
          }}
          rows={compact ? 2 : 3}
          placeholder="Message NEXUS... (Enter to send, Shift+Enter for a new line)"
          aria-label="Message NEXUS"
          autoFocus
          style={{ flex: 1, resize: "none", background: "rgba(2,6,23,0.7)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "10px", color: "#e2e8f0", fontSize: "13px", padding: "9px 11px", fontFamily: "inherit", lineHeight: 1.45 }}
        />
        <button
          type="button"
          onClick={() => {
            setVoiceTip((v) => !v);
            inputRef.current?.focus();
          }}
          style={{ ...iconButton, height: "38px", width: "38px", justifyContent: "center" }}
          aria-label="Speak instead of typing"
          title="Speak instead of typing"
        >
          <Mic size={16} />
        </button>
        <button
          type="submit"
          disabled={!text.trim() || busy || loadingChat}
          aria-label="Send"
          style={{ ...iconButton, height: "38px", width: "38px", justifyContent: "center", background: text.trim() && !busy && !loadingChat ? "#4ecdc4" : "rgba(255,255,255,0.06)", color: text.trim() && !busy && !loadingChat ? "#06070b" : "#64748b" }}
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}

const iconButton = {
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  background: "rgba(255,255,255,0.06)",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: "8px",
  color: "#cbd5e1",
  cursor: "pointer",
  fontSize: "12px",
  padding: "5px 7px",
} as const;
