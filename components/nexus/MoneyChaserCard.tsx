"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, BarChart3, Copy, HandCoins, Mail } from "lucide-react";
import { NexusButton, NexusSwitch, useNexusToast } from "@/components/nexus/ui";
import type { ChaserView } from "@/lib/nexus/money/chaser";
import type { WeekReportView } from "@/lib/nexus/money/week-report";

const card = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const h2 = { fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "8px" } as const;
const muted = { fontSize: "12.5px", color: "#94a3b8", lineHeight: 1.55, margin: "6px 0 0" } as const;

const warn = { ...muted, color: "#fbbf24", display: "flex", gap: "6px", alignItems: "flex-start" } as const;

const GMAIL_TEXT: Record<string, string> = {
  NOT_TRIED: "Not in Gmail yet. Check who it goes to, then tap Save drafts to Gmail. Or copy it.",
  SAVING: "Saving to Gmail Drafts...",
  SAVED: "In your Gmail Drafts",
  FAILED: "Gmail did not save it. Copy it instead.",
  NO_EMAIL: "No email for this customer — copy the reminder instead.",
  PICK_EMAIL: "This customer has more than one email. Pick who it goes to before saving to Gmail.",
  NOT_CONNECTED: "Gmail not connected. Copy it instead.",
};

type Customer = ChaserView["customers"][number];

interface Reply {
  chaser: ChaserView;
  report: WeekReportView;
  error?: string;
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p style={warn}>
      <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: "2px" }} aria-hidden /> <span>{children}</span>
    </p>
  );
}

/** Who the Gmail draft goes to, shown before saving. Two or more emails: the user picks one. */
function Recipient({ c, picked, onPick }: { c: Customer; picked: string; onPick: (email: string) => void }) {
  if (c.emailChoices.length > 1 && c.gmailStatus !== "SAVED") {
    return (
      <label style={{ ...muted, display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
        To:
        <select
          value={picked}
          onChange={(e) => onPick(e.target.value)}
          style={{ maxWidth: "100%", minWidth: 0, background: "rgba(2, 6, 23, 0.6)", color: "#e2e8f0", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "6px", padding: "3px 6px", fontSize: "12.5px" }}
        >
          <option value="">Pick an email</option>
          {c.emailChoices.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (!c.email) return null;
  return <p style={{ ...muted, wordBreak: "break-all" }}>To: {c.email}</p>;
}

function CustomerRow({ c, picked, onPick, onCopy }: { c: Customer; picked: string; onPick: (email: string) => void; onCopy: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const status = c.gmailStatus === "PICK_EMAIL" && picked ? GMAIL_TEXT.NOT_TRIED : GMAIL_TEXT[c.gmailStatus];
  return (
    <li style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "10px 0" }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ fontSize: "13px", color: "#e2e8f0", flex: 1, minWidth: 0, wordBreak: "break-word" }}>{c.line}</span>
        <NexusButton variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {open ? "Hide draft" : "See draft"}
        </NexusButton>
        <NexusButton variant="ghost" size="sm" icon={<Copy size={12} />} onClick={() => onCopy(`${c.subject}\n\n${c.body}`)}>
          Copy
        </NexusButton>
      </div>
      <Recipient c={c} picked={picked} onPick={onPick} />
      {status && <p style={{ ...muted, color: c.gmailStatus === "SAVED" ? "#34d399" : "#94a3b8" }}>{status}</p>}
      {c.gmailStale && <Warning>Gmail draft may be out of date — check before sending. Compare it with the draft here.</Warning>}
      {c.olderGmailDraft && <Warning>Last week&apos;s reminder for this customer may still be in Gmail Drafts. Delete the old one so only one is sent.</Warning>}
      {open && (
        <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", fontSize: "12.5px", color: "#cbd5e1", background: "rgba(2, 6, 23, 0.6)", borderRadius: "8px", padding: "10px", margin: "8px 0 0" }}>
          {`Subject: ${c.subject}\n\n${c.body}`}
        </pre>
      )}
    </li>
  );
}

/** Today page: Money Chaser (who owes you, with reminder drafts) and last week's "What NEXUS did for you". */
/** `refreshKey`: the Today page bumps it after "Write it again now" or Refresh, so the card reads again. */
export default function MoneyChaserCard({ workspaceId, refreshKey = 0 }: { workspaceId: string; refreshKey?: number }) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspaceId}/money-chaser`;
  const [data, setData] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Record<string, string>>({});

  const read = async (res: Response) => {
    const reply = (await res.json().catch(() => ({}))) as Reply;
    if (!res.ok) throw new Error(res.status === 403 ? "Only the workspace owner or an admin can do this." : reply.error || "NEXUS couldn't do that. Try again.");
    return reply;
  };

  const load = useCallback(() => {
    fetch(base, { cache: "no-store" })
      .then(read)
      .then(setData)
      .catch(() => setData(null));
  }, [base]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const chase = (saveToGmail: boolean) => {
    setBusy(true);
    const recipients = Object.fromEntries(Object.entries(picks).filter(([, email]) => email));
    fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saveToGmail, recipients }) })
      .then(read)
      .then((reply) => {
        setData(reply);
        const saved = reply.chaser.customers.filter((c) => c.gmailStatus === "SAVED").length;
        addToast({ type: "success", title: "Reminders drafted", description: saved ? `${saved} saved in Gmail Drafts. Nothing was sent.` : "Copy each one and send it yourself. Nothing was sent." });
      })
      .catch((err: Error) => addToast({ type: "error", title: "Couldn't draft the reminders", description: err.message }))
      .finally(() => setBusy(false));
  };

  const setAutoGmail = (autoGmail: boolean) => {
    setBusy(true);
    fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ autoGmail }) })
      .then(async (res) => {
        const reply = (await res.json().catch(() => ({}))) as { autoGmail?: boolean; error?: string };
        if (!res.ok) throw new Error(res.status === 403 ? "Only the workspace owner or an admin can do this." : reply.error || "NEXUS couldn't do that. Try again.");
        return Boolean(reply.autoGmail);
      })
      .then((on) => {
        setData((d) => (d ? { ...d, chaser: { ...d.chaser, autoGmail: on } } : d));
        addToast({ type: "success", title: on ? "Monday drafts will go to Gmail" : "Monday drafts stay in NEXUS", description: on ? "Saved as drafts only. NEXUS never sends them." : "Tap Save drafts to Gmail when you want them there." });
      })
      .catch((err: Error) => addToast({ type: "error", title: "Couldn't change the setting", description: err.message }))
      .finally(() => setBusy(false));
  };

  const copy = (text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => addToast({ type: "success", title: "Copied", description: "Paste it into email or WhatsApp and send it yourself." }))
      .catch(() => addToast({ type: "error", title: "Couldn't copy", description: "Open the draft and copy the text by hand." }));
  };

  if (!data) return null;
  const { chaser, report } = data;
  const nothingOwed = chaser.customers.length === 0 && chaser.paidGmailDrafts.length === 0;
  const pickedFor = (c: Customer) => picks[c.key] ?? (c.emailChoices.length > 1 ? c.email || "" : "");

  const chaserCard = nothingOwed ? (
    <section style={{ ...card, padding: "12px 18px" }} aria-label="Money Chaser">
      <p style={{ ...muted, margin: 0, display: "flex", gap: "8px", alignItems: "center" }}>
        <HandCoins size={14} color="#4ecdc4" aria-hidden /> Money Chaser: no customer is overdue.
      </p>
    </section>
  ) : (
      <section style={card} aria-label="Money Chaser">
        <h2 style={h2}>
          <HandCoins size={16} color="#4ecdc4" /> Money Chaser
        </h2>
        <p style={{ fontSize: "14px", color: "#f8fafc", margin: "0 0 4px", fontWeight: 600 }}>{chaser.headline}</p>
        {chaser.paidGmailDrafts.length > 0 && (
          <Warning>
            No longer overdue: {chaser.paidGmailDrafts.map((p) => p.name).join(", ")}. Their reminder may still be in Gmail Drafts. Delete it there so it isn&apos;t sent by mistake.
          </Warning>
        )}
        {chaser.customers.length > 0 && (
          <>
            <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }}>
              {chaser.customers.map((c) => (
                <CustomerRow key={c.key} c={c} picked={pickedFor(c)} onPick={(email) => setPicks((p) => ({ ...p, [c.key]: email }))} onCopy={copy} />
              ))}
            </ul>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
              {chaser.gmailConnected && (
                <NexusButton variant="primary" size="sm" loading={busy} icon={<Mail size={13} />} onClick={() => chase(true)}>
                  Save drafts to Gmail
                </NexusButton>
              )}
              <NexusButton variant="ghost" size="sm" loading={busy} onClick={() => chase(false)}>
                Check again now
              </NexusButton>
            </div>
          </>
        )}
        {chaser.gmailConnected && (
          <div style={{ marginTop: "12px", display: "grid", gap: "4px" }}>
            <NexusSwitch
              id="money-chaser-auto-gmail"
              checked={chaser.autoGmail}
              disabled={busy}
              onChange={(on) => setAutoGmail(on)}
              label="Put Monday reminders in my Gmail Drafts automatically"
            />
            <p style={{ ...muted, margin: 0 }}>It only saves drafts in Gmail. NEXUS never sends them. Off: drafts stay here until you tap Save drafts to Gmail.</p>
          </div>
        )}
        <p style={muted}>Drafts only. NEXUS never sends a reminder: you check it and send it yourself. Every Monday the total also comes in your morning brief.</p>
      </section>
  );

  return (
    <>
      {chaserCard}

      <section style={card} aria-label="What NEXUS did for you">
        <h2 style={h2}>
          <BarChart3 size={16} color="#4ecdc4" /> What NEXUS did for you
        </h2>
        <p style={{ fontSize: "12px", color: "#94a3b8", margin: "0 0 6px" }}>
          Last week, {report.weekStart} to {report.weekEnd}
        </p>
        <p style={{ fontSize: "14px", color: "#f8fafc", margin: 0, fontWeight: 600 }}>{report.headline}</p>
        {report.items.length > 0 && (
          <ul style={{ margin: "8px 0 0", paddingLeft: "18px", display: "grid", gap: "4px" }}>
            {report.items.map((item) => (
              <li key={item} style={{ fontSize: "13px", color: "#cbd5e1" }}>
                {item}
              </li>
            ))}
          </ul>
        )}
        {report.tip && <p style={{ ...muted, color: "#e2e8f0" }}>{report.tip}</p>}
        <p style={muted}>Counted from what NEXUS saved on this PC. {report.hoursNote}</p>
      </section>
    </>
  );
}
