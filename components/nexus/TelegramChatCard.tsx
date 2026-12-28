"use client";

import { errorMessage } from "@/lib/error-message";
import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { useNexusToast } from "@/components/nexus/ui";

interface ChatStatus {
  enabled: boolean;
  lastPullAt: string | null;
  lastError: string | null;
}

const card = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const labelStyle = { display: "flex", gap: "10px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: "pointer" } as const;
const hint = { margin: "4px 0 0 26px", fontSize: "12px", color: "#94a3b8", lineHeight: 1.5 } as const;

/** "Chat with NEXUS on Telegram": message your own bot from your phone and NEXUS on this PC answers. */
export default function TelegramChatCard({ workspaceId, telegramConnected }: { workspaceId: string; telegramConnected: boolean }) {
  const { addToast } = useNexusToast();
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workspaces/${workspaceId}/telegram-chat`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => !cancelled && data && setStatus(data as ChatStatus))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/telegram-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = (await res.json().catch(() => ({}))) as ChatStatus & { error?: string };
      if (!res.ok) throw new Error(data.error || "NEXUS couldn't change this setting.");
      setStatus(data);
      addToast({
        type: "success",
        title: enabled ? "Telegram chat is on" : "Telegram chat is off",
        description: enabled ? "Your bot just sent you a hello. Message it and NEXUS answers from this PC." : undefined,
      });
    } catch (err) {
      addToast({ type: "error", title: "Not changed", description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={card} aria-label="Chat with NEXUS on Telegram">
      <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 14px", display: "flex", alignItems: "center", gap: "8px" }}>
        <MessageCircle size={16} color="#4ecdc4" /> Chat with NEXUS on Telegram
      </h2>
      <label style={{ ...labelStyle, cursor: telegramConnected ? "pointer" : "not-allowed", opacity: telegramConnected ? 1 : 0.6 }}>
        <input type="checkbox" checked={Boolean(status?.enabled)} disabled={busy || !telegramConnected || !status} onChange={(e) => void toggle(e.target.checked)} />
        Answer my Telegram messages
      </label>
      <p style={hint}>
        Message your own bot from your phone: &quot;Add eggs to my shopping list&quot;, &quot;MRT from Jurong East to Raffles Place&quot;, &quot;Grab to Tampines&quot;. NEXUS on
        this PC answers in the same chat. Anything that sends, posts or pays comes with Approve and Reject buttons. When this PC is off, the bot says so and NEXUS
        answers when the PC is back on.
      </p>
      {!telegramConnected && <p style={{ ...hint, color: "#fbbf24" }}>Connect your Telegram bot and set its chat ID first (Settings, on the left).</p>}
      {status?.enabled && status.lastError && <p style={{ ...hint, color: "#f87171" }}>Last problem: {status.lastError}</p>}
      {status?.enabled && !status.lastError && status.lastPullAt && (
        <p style={hint}>Last checked for messages: {new Date(status.lastPullAt).toLocaleTimeString("en-SG", { hour: "2-digit", minute: "2-digit" })}</p>
      )}
    </section>
  );
}
