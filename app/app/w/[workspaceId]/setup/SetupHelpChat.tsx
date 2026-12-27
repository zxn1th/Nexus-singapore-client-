"use client";

import { useState } from "react";
import Link from "next/link";
import { HelpCircle, Send } from "lucide-react";
import { NexusButton, NexusDialog, NexusInput } from "@/components/nexus/ui";
import { HELP_TOPICS, MAX_HELP_HISTORY, MAX_HELP_QUESTION } from "@/lib/ai/setup-help";
import { isNoAiReply, postJson } from "./tour-api";
import { Notice, TOUR_COLORS } from "./tour-ui";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function HelpTopics() {
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
      {HELP_TOPICS.map((t) => (
        <li key={t.title} style={{ fontSize: "13px", lineHeight: 1.5, color: "rgba(255, 255, 255, 0.85)" }}>
          <strong style={{ color: "#fff" }}>{t.title}</strong> <span style={{ color: TOUR_COLORS.muted }}>({t.where})</span>: {t.what}
        </li>
      ))}
    </ul>
  );
}

/** "Help" on the Getting started page: answers how-do-I questions with the user's own AI. */
export default function SetupHelpChat({ workspaceId, setupHref }: { workspaceId: string; setupHref: string }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [sending, setSending] = useState(false);
  const [noAi, setNoAi] = useState(false);
  const [error, setError] = useState<{ title: string; nextStep?: string } | null>(null);

  const send = async () => {
    const q = question.trim();
    if (!q) return;
    setSending(true);
    setError(null);
    const history = messages.slice(-MAX_HELP_HISTORY);
    setMessages((prev) => [...prev, { role: "user", content: q }]);
    setQuestion("");
    try {
      const reply = await postJson<{ answer?: string; error?: string; nextStep?: string; code?: string }>(
        `/api/workspaces/${workspaceId}/setup/help`,
        { question: q, history }
      );
      if (isNoAiReply(reply)) {
        setNoAi(true);
        return;
      }
      const answer = reply.data.answer;
      if (!reply.ok || !answer) {
        setError({ title: reply.data.error || "Help couldn't answer that", nextStep: reply.data.nextStep });
        return;
      }
      setMessages((prev) => [...prev, { role: "assistant", content: answer }]);
    } catch {
      setError({ title: "NEXUS couldn't reach the AI service", nextStep: "Check this computer is online, then try again." });
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <NexusButton size="sm" variant="secondary" onClick={() => setOpen(true)} icon={<HelpCircle size={14} />}>
        Help
      </NexusButton>
      <NexusDialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title="How can we help?"
        eyebrow="NEXUS HELP"
        description="Ask how to do something in NEXUS. Answers come from your own AI, using NEXUS's built-in guide."
        size="md"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {noAi ? (
            <>
              <Notice tone="warning" title="Connect an AI to chat with Help">
                <Link href={setupHref} style={{ color: TOUR_COLORS.teal, fontWeight: 600 }} onClick={() => setOpen(false)}>
                  Open the setup guide
                </Link>
                . Meanwhile, here&apos;s where everything is:
              </Notice>
              <HelpTopics />
            </>
          ) : (
            <>
              {messages.length === 0 && (
                <p style={{ fontSize: "13px", color: TOUR_COLORS.muted, margin: 0 }}>
                  For example: &quot;How do I add a price list?&quot; or &quot;Where do I approve a post?&quot;
                </p>
              )}
              <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "320px", overflowY: "auto" }}>
                {messages.map((m, i) => (
                  <div
                    key={i}
                    style={{
                      alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                      maxWidth: "88%",
                      whiteSpace: "pre-wrap",
                      fontSize: "13px",
                      lineHeight: 1.55,
                      padding: "8px 12px",
                      borderRadius: "10px",
                      color: "#fff",
                      background: m.role === "user" ? "rgba(78, 205, 196, 0.15)" : "rgba(255, 255, 255, 0.06)",
                    }}
                  >
                    {m.content}
                  </div>
                ))}
              </div>
              {error && (
                <Notice tone="error" title={error.title}>
                  {error.nextStep}
                </Notice>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!sending) send();
                }}
                style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}
              >
                <div style={{ flex: 1 }}>
                  <NexusInput
                    aria-label="Your question"
                    value={question}
                    maxLength={MAX_HELP_QUESTION}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="How do I..."
                  />
                </div>
                <NexusButton type="submit" variant="primary" loading={sending} disabled={!question.trim()} icon={<Send size={13} />}>
                  Ask
                </NexusButton>
              </form>
            </>
          )}
        </div>
      </NexusDialog>
    </>
  );
}
