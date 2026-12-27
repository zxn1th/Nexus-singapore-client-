"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Smartphone } from "lucide-react";
import { NexusButton } from "@/components/nexus/ui";
import { card, hint, input } from "@/components/nexus/safety/styles";

interface Status {
  botfatherQr: string;
  bot: { username: string; link: string; qr: string; code: string } | null;
  chatReady: boolean;
}

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

// The QR SVG is 180px (qrSvg in lib/nexus/telegram-setup.ts) plus 6px padding each side. A smaller box let it spill over step 1's text.
const QR_BOX_PX = 192;
const qrBox: React.CSSProperties = { width: `${QR_BOX_PX}px`, height: `${QR_BOX_PX}px`, boxSizing: "border-box", overflow: "hidden", background: "#fff", borderRadius: "10px", padding: "6px", flexShrink: 0 };
const stepNo: React.CSSProperties = {
  width: "24px",
  height: "24px",
  borderRadius: "999px",
  background: "rgba(78,205,196,0.15)",
  color: "#4ecdc4",
  fontSize: "12px",
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};

/** "Get NEXUS on your phone": scan, paste one code, press Start. Three steps, no chat IDs. */
export default function PhoneHelper({ workspaceId, onDone }: { workspaceId: string; onDone?: () => void }) {
  const base = `/api/workspaces/${encodeURIComponent(workspaceId)}/telegram-setup`;
  const [status, setStatus] = useState<Status | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus((await call(base)) as unknown as Status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }, [base]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const saveToken = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await call(base, { method: "POST", body: JSON.stringify({ token }) });
      setStatus(data.status as Status);
      setToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const lookForHi = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const data = await call(base, { method: "POST", body: JSON.stringify({ findChat: true }) });
      setStatus(data.status as Status);
      if (data.name) {
        setNote(`Found you, ${String(data.name)}! Check your phone: NEXUS just sent you a message.`);
        onDone?.();
      } else {
        setNote(`NEXUS hasn't seen it yet. Scan the code again and press Start (or send ${status?.bot?.code ?? "the number"} to your bot), wait 5 seconds, then press the button again.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return (
      <section id="phone" style={card} aria-label="Get NEXUS on your phone">
        <h2 style={{ fontSize: "15px", color: "#f8fafc", margin: 0, display: "flex", gap: "8px", alignItems: "center" }}>
          <Smartphone size={16} color="#4ecdc4" /> Get NEXUS on your phone
        </h2>
        <p style={{ ...hint, marginTop: "8px" }}>{error || "Loading..."}</p>
      </section>
    );
  }

  if (status.bot && status.chatReady) {
    return (
      <section id="phone" style={card} aria-label="NEXUS on your phone">
        <h2 style={{ fontSize: "15px", color: "#f8fafc", margin: 0, display: "flex", gap: "8px", alignItems: "center" }}>
          <CheckCircle2 size={16} color="#34d399" /> NEXUS is on your phone
        </h2>
        <p style={{ ...hint, marginTop: "8px" }}>
          Your bot is @{status.bot.username}. Tick &ldquo;Also send it to my Telegram&rdquo; to get your morning summary there, and switch on &ldquo;Answer my Telegram messages&rdquo; to chat with NEXUS from your phone.
        </p>
        {note && <p style={{ ...hint, color: "#34d399", marginTop: "8px" }}>{note}</p>}
      </section>
    );
  }

  return (
    <section id="phone" style={card} aria-label="Get NEXUS on your phone">
      <h2 style={{ fontSize: "16px", color: "#f8fafc", margin: "0 0 4px", display: "flex", gap: "8px", alignItems: "center" }}>
        <Smartphone size={17} color="#4ecdc4" /> Get NEXUS on your phone
      </h2>
      <p style={{ ...hint, margin: "0 0 16px" }}>About 3 minutes. You need Telegram on your phone.</p>

      {/* Step 1 */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "16px", opacity: status.bot ? 0.55 : 1 }}>
        <span style={stepNo}>{status.bot ? "✓" : 1}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ color: "#f1f5f9", fontSize: "14px", margin: "0 0 6px", fontWeight: 600 }}>Make your own NEXUS bot</p>
          {!status.bot && (
            <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "flex-start" }}>
              <div style={qrBox} aria-label="QR code that opens BotFather in Telegram" dangerouslySetInnerHTML={{ __html: status.botfatherQr }} />
              <ol style={{ ...hint, fontSize: "13px", margin: 0, paddingLeft: "18px", flex: "1 1 200px", lineHeight: 1.7 }}>
                <li>Scan this with your phone camera. It opens <b>BotFather</b> in Telegram.</li>
                <li>Press <b>Start</b>, then type <b>/newbot</b> and send it.</li>
                <li>It asks for a name: type anything, like <b>My NEXUS</b>.</li>
                <li>It asks for a username ending in <b>bot</b>, like <b>karthik_nexus_bot</b>.</li>
                <li>BotFather replies with a long code like <b>123456789:AAH…</b>. Copy it.</li>
              </ol>
            </div>
          )}
        </div>
      </div>

      {/* Step 2 */}
      <div style={{ display: "flex", gap: "12px", marginBottom: "16px", opacity: status.bot ? 0.55 : 1 }}>
        <span style={stepNo}>{status.bot ? "✓" : 2}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ color: "#f1f5f9", fontSize: "14px", margin: "0 0 6px", fontWeight: 600 }}>
            {status.bot ? `Bot connected: @${status.bot.username}` : "Paste the code here"}
          </p>
          {!status.bot && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (token.trim()) void saveToken();
              }}
              style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}
            >
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste the code from BotFather"
                aria-label="Code from BotFather"
                autoComplete="off"
                spellCheck={false}
                style={{ ...input, flex: "1 1 240px" }}
              />
              <NexusButton type="submit" variant="primary" loading={busy} disabled={!token.trim()}>
                Connect
              </NexusButton>
            </form>
          )}
        </div>
      </div>

      {/* Step 3 */}
      <div style={{ display: "flex", gap: "12px", opacity: status.bot ? 1 : 0.45 }}>
        <span style={stepNo}>3</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ color: "#f1f5f9", fontSize: "14px", margin: "0 0 6px", fontWeight: 600 }}>Link your phone</p>
          {status.bot ? (
            <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", alignItems: "flex-start" }}>
              <div style={qrBox} aria-label={`QR code that opens @${status.bot.username}`} dangerouslySetInnerHTML={{ __html: status.bot.qr }} />
              <div style={{ flex: "1 1 200px" }}>
                <p style={{ ...hint, fontSize: "13px", margin: "0 0 10px", lineHeight: 1.7 }}>
                  Scan this to open <b>@{status.bot.username}</b> and press <b>Start</b>. Then press the button below.
                </p>
                <p style={{ ...hint, fontSize: "12px", margin: "0 0 10px" }}>
                  No Start button? Send this number to your bot instead: <b style={{ color: "#f1f5f9", letterSpacing: ".1em" }}>{status.bot.code}</b>
                </p>
                <NexusButton variant="primary" loading={busy} onClick={() => void lookForHi()}>
                  I pressed Start
                </NexusButton>
              </div>
            </div>
          ) : (
            <p style={{ ...hint, fontSize: "13px", margin: 0 }}>After step 2.</p>
          )}
        </div>
      </div>

      {note && <p role="status" style={{ ...hint, color: "#fbbf24", marginTop: "14px" }}>{note}</p>}
      {error && (
        <p role="alert" style={{ color: "#f87171", fontSize: "13px", marginTop: "14px", display: "flex", gap: "6px", alignItems: "flex-start" }}>
          <AlertCircle size={14} style={{ flexShrink: 0, marginTop: "2px" }} /> {error}
        </p>
      )}
    </section>
  );
}
