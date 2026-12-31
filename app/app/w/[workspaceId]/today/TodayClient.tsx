"use client";

import styles from "./today.module.css";
import { useState } from "react";
import Link from "next/link";
import { AlertCircle, CalendarClock, ChevronDown, ChevronRight, RefreshCw, Send, Sun } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import BriefSections from "@/components/nexus/BriefSections";
import TelegramChatCard from "@/components/nexus/TelegramChatCard";
import PhoneAppCard from "@/components/nexus/PhoneAppCard";
import PhoneHelper from "@/components/nexus/PhoneHelper";
import TodayPackCard from "@/components/nexus/packs/TodayPackCard";
import { featureAvailable } from "@/lib/nexus/product-profile";
import MoneyChaserCard from "@/components/nexus/MoneyChaserCard";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import { useDailyBrief, type BriefPatch } from "@/components/nexus/useDailyBrief";
import { DEFAULT_BRIEF_TIME, friendlyDate, isValidBriefTime, singaporeDate, type BriefView } from "@/lib/nexus/brief/rules";

const card = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
const inputStyle = {
  background: "rgba(2, 6, 23, 0.6)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "8px",
  color: "#e2e8f0",
  fontSize: "13px",
  padding: "6px 8px",
};
const labelStyle = { display: "flex", gap: "10px", alignItems: "center", fontSize: "13px", color: "#e2e8f0", cursor: "pointer" } as const;
const hint = { margin: "4px 0 0 26px", fontSize: "12px", color: "#94a3b8", lineHeight: 1.5 } as const;

function TelegramLine({ brief }: { brief: BriefView }) {
  if (brief.telegramStatus === "SENT") return <span style={{ fontSize: "12px", color: "#34d399" }}>Sent to your Telegram</span>;
  if (brief.telegramStatus === "FAILED") return <span style={{ fontSize: "12px", color: "#fbbf24" }}>Not sent to Telegram: {brief.telegramError}</span>;
  return null;
}

function HistoryItem({ brief }: { brief: BriefView }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", padding: "12px 0", background: "none", border: 0, color: "#e2e8f0", fontSize: "13px", cursor: "pointer", textAlign: "left" }}
      >
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span style={{ fontWeight: 600 }}>{friendlyDate(brief.date)}</span>
        <span style={{ marginLeft: "auto" }}>
          <TelegramLine brief={brief} />
        </span>
      </button>
      {open && (
        <div style={{ padding: "0 0 12px 22px" }}>
          <BriefSections brief={brief} />
        </div>
      )}
    </div>
  );
}

function SettingsCard({
  workspaceId,
  data,
  busy,
  onSave,
}: {
  workspaceId: string;
  data: NonNullable<ReturnType<typeof useDailyBrief>["data"]>;
  busy: boolean;
  onSave: (patch: BriefPatch) => void;
}) {
  const { settings, telegram } = data;
  const [time, setTime] = useState(settings.time || DEFAULT_BRIEF_TIME);
  const [chat, setChat] = useState(settings.telegramChatId || "");

  return (
    <section style={card} aria-label="Daily brief settings">
      <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 14px", display: "flex", alignItems: "center", gap: "8px" }}>
        <CalendarClock size={16} color="#4ecdc4" /> Settings
      </h2>
      <div style={{ display: "grid", gap: "16px" }}>
        <div>
          <label style={labelStyle}>
            <input type="checkbox" checked={settings.enabled} disabled={busy} onChange={(e) => onSave({ enabled: e.target.checked })} />
            Write my brief every morning
          </label>
          <p style={hint}>NEXUS writes it while it&apos;s running. If NEXUS was closed at that time, it writes it when you next open NEXUS that day.</p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginLeft: "26px" }}>
          <label htmlFor="brief-time" style={{ fontSize: "13px", color: "#cbd5e1" }}>
            Time each day
          </label>
          <input
            id="brief-time"
            type="time"
            value={time}
            disabled={busy}
            onChange={(e) => setTime(e.target.value)}
            onBlur={() => isValidBriefTime(time) && time !== settings.time && onSave({ time })}
            style={inputStyle}
          />
          <span style={{ fontSize: "12px", color: "#94a3b8" }}>Singapore time</span>
        </div>

        <div>
          <label style={{ ...labelStyle, cursor: telegram.connected ? "pointer" : "not-allowed", opacity: telegram.connected ? 1 : 0.6 }}>
            <input
              type="checkbox"
              checked={settings.sendTelegram && telegram.connected}
              disabled={busy || !telegram.connected}
              onChange={(e) => onSave({ sendTelegram: e.target.checked })}
            />
            <Send size={13} /> Also send it to my Telegram
          </label>
          {!telegram.connected ? (
            <p style={hint}>
              Connect your Telegram bot first: open{" "}
              <Link href={`/app/w/${workspaceId}/connections`} style={{ color: "#4ecdc4" }}>
                Integrations
              </Link>
              , choose Telegram, paste the token from @BotFather and your chat ID. Then switch this on.
            </p>
          ) : (
            <p style={hint}>
              Switching this on is your OK for NEXUS to send your own brief to your own chat each morning. Each send is listed in Approvals as approved by you.
              {data.cloud?.active
                ? " The NEXUS cloud sends it at this time even when this PC is off."
                : settings.sendTelegram && settings.enabled
                  ? " Switch on cloud posting (Approvals, reels) and it is sent even when this PC is off."
                  : ""}
            </p>
          )}
          {telegram.connected && (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", margin: "8px 0 0 26px" }}>
              <label htmlFor="brief-chat" style={{ fontSize: "13px", color: "#cbd5e1" }}>
                Chat ID
              </label>
              <input
                id="brief-chat"
                value={chat}
                placeholder={telegram.hasChat && !settings.telegramChatId ? "Using the chat saved with your bot" : "e.g. 987654321"}
                disabled={busy}
                onChange={(e) => setChat(e.target.value)}
                onBlur={() => chat.trim() !== (settings.telegramChatId || "") && onSave({ telegramChatId: chat.trim() || null })}
                style={{ ...inputStyle, width: "min(100%, 240px)" }}
              />
              {!telegram.hasChat && <span style={{ fontSize: "12px", color: "#fbbf24" }}>Needed: send your bot a message, then use @userinfobot to see your chat ID.</span>}
              <span style={{ fontSize: "12px", color: "#94a3b8", width: "100%" }}>Changing the chat ID switches sending off; switch it on again to OK the new chat.</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default function TodayClient({ workspace, due }: { workspace: WorkspaceViewModel; due: number | null }) {
  const { addToast } = useNexusToast();
  const { data, loadError, busy, load, save, runNow } = useDailyBrief(workspace.id);
  const today = singaporeDate();
  const latest = data?.briefs[0];
  const todays = latest?.date === today ? latest : null;
  const history = (data?.briefs || []).filter((b) => b !== todays);
  // Cards that read their own data (Money Chaser and the weekly report) read again after a new brief or Refresh.
  const [cardsKey, setCardsKey] = useState(0);

  const onSave = (patch: BriefPatch) => {
    save(patch).catch((err) => addToast({ type: "error", title: "Not saved", description: err.message }));
  };
  const onRun = () => {
    // The server sends to Telegram only when "Also send it to my Telegram" is on. The saved status
    // can still say SENT from an earlier send, so check the switch as well as the result.
    const sendOn = !!data?.settings.sendTelegram;
    runNow()
      .then((brief) => {
        setCardsKey((k) => k + 1);
        const title = "Today's brief is ready";
        if (!sendOn) return addToast({ type: "success", title });
        if (brief.telegramStatus === "SENT") return addToast({ type: "success", title, description: "It was also sent to your Telegram." });
        addToast({ type: "warning", title, description: `It wasn't sent to Telegram: ${brief.telegramError || "Telegram did not confirm the message."}` });
      })
      .catch((err) => addToast({ type: "error", title: "Couldn't write the brief", description: err.message }));
  };

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="today" />
      <main className="subpage-content" style={{ maxWidth: "1100px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "24px", gap: "16px", flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
              <Sun size={22} color="#fbbf24" /> Today
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "640px" }}>
              Review your tasks, messages and payments for the day.
            </p>
          </div>
          <div className={styles.actions}>
            <NexusButton disabled={busy} variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={() => {
              void load();
              setCardsKey((k) => k + 1);
            }}>
              Refresh
            </NexusButton>
            <NexusButton variant="primary" size="sm" disabled={!data} loading={busy} icon={<Sun size={13} />} onClick={onRun}>
              {todays ? "Write it again now" : "Write today's brief now"}
            </NexusButton>
          </div>
        </div>

        {due !== null && <Link href={"/app/w/" + workspace.id + "/customers"} className={styles.work}>
          <strong>{due ? due + (due === 1 ? " task needs attention" : " tasks need attention") : "Customer work"}</strong>
          <span>{due ? "Review due work" : "Assign a request or check a follow-up"} →</span>
        </Link>}
        {loadError && (
          <div role="alert" className={styles.error}>
            <AlertCircle size={14} /> {loadError}
          </div>
        )}

        <div className={styles.board}>
          <section style={card} aria-label="Today's brief">
            <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 4px" }}>{friendlyDate(today)}</h2>
            {!data ? (
              <p role="status" className={styles.status}>{loadError ? "Use Refresh to retry." : "Loading your brief…"}</p>
            ) : todays ? (
              <>
                <TelegramLine brief={todays} />
                <div style={{ marginTop: "8px" }}>
                  <BriefSections brief={todays} />
                </div>
              </>
            ) : (
              <p style={{ fontSize: "13px", color: "#94a3b8", lineHeight: 1.6 }}>
                {data.settings.enabled
                  ? `No brief yet today. NEXUS writes it at ${data.settings.time}, or press "Write today's brief now".`
                  : "The daily brief is off. Switch it on in Settings, or press \"Write today's brief now\" to see one."}
              </p>
            )}
          </section>

          {data && (
            <SettingsCard
              key={`${data.settings.time}|${data.settings.telegramChatId || ""}`}
              workspaceId={workspace.id}
              data={data}
              busy={busy}
              onSave={onSave}
            />
          )}
          <MoneyChaserCard workspaceId={workspace.id} refreshKey={cardsKey} />
          {featureAvailable("packs") && <TodayPackCard workspaceId={workspace.id} />}
          <PhoneHelper workspaceId={workspace.id} onDone={() => void load()} />
          {data && <TelegramChatCard workspaceId={workspace.id} telegramConnected={Boolean(data.telegram.connected && data.telegram.hasChat)} />}
          <PhoneAppCard workspaceId={workspace.id} />
        </div>

        {history.length > 0 && (
          <section style={{ ...card, marginTop: "18px" }} aria-label="Earlier briefs">
            <h2 style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 4px" }}>Earlier briefs</h2>
            {history.map((b) => (
              <HistoryItem key={b.id} brief={b} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
