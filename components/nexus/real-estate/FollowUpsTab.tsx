"use client";

import { startPageRequest } from "../start-page-request";

import { useCallback, useEffect, useState } from "react";
import type { FollowUpView } from "@/lib/nexus/real-estate/service";
import { card, hint } from "@/components/nexus/safety/styles";
import { useNexusToast } from "@/components/nexus/ui";
import { BandTag, Notice, Tag, disabled, errorText, ghostBtn, h2, primaryBtn, reaGet, reaPost, row, sgDayLabel } from "./shared";

const STATUS: Record<string, string> = { DUE: "Not drafted", DRAFTED: "Draft waiting for approval", DONE: "Done", SKIPPED: "Skipped" };

export default function FollowUpsTab({ workspaceId, onOpenLead, onChanged }: { workspaceId: string; onOpenLead: (id: string) => void; onChanged: () => void }) {
  const { addToast } = useNexusToast();
  const [items, setItems] = useState<FollowUpView[] | null>(null);
  const [today, setToday] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await reaGet<{ followUps: FollowUpView[]; today: string }>(workspaceId, "followups", {}, signal);
      if (signal?.aborted) return;
      setItems(res.followUps);
      setToday(res.today);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(errorText(err));
    }
  }, [workspaceId]);
  useEffect(() => {
    return startPageRequest(signal => void load(signal));
  }, [load]);

  const run = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try {
      await reaPost(workspaceId, body);
      addToast({ type: "success", title: done });
      await load();
      onChanged();
    } catch (err) {
      addToast({ type: "error", title: "Not done", description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const open = (items || []).filter((f) => f.status === "DUE" || f.status === "DRAFTED");
  const due = open.filter((f) => f.dueOn <= today && !f.paused && !f.blocked);
  const paused = open.filter((f) => f.paused && !f.blocked);
  const later = open.filter((f) => f.dueOn > today && !f.paused && !f.blocked);

  const line = (f: FollowUpView, action: "draft" | "resume" | "none") => (
    <li key={f.id} style={{ borderTop: "1px solid rgba(255,255,255,0.06)", padding: "10px 0" }}>
      <div style={{ ...row, justifyContent: "space-between" }}>
        <div style={row}>
          <button type="button" onClick={() => onOpenLead(f.leadId)} style={{ background: "none", border: 0, padding: 0, color: "#e2e8f0", fontSize: "14px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}>
            {f.leadName}
          </button>
          <BandTag band={f.band} score={null} />
          <Tag>Day {f.dayOffset}</Tag>
        </div>
        <div style={row}>
          {action === "draft" && f.status === "DUE" && (
            <button type="button" style={disabled(primaryBtn, busy)} disabled={busy} onClick={() => void run({ action: "draftFollowUp", id: f.id }, "Follow-up drafted. Approve it in the WhatsApp agent tab.")}>
              Draft follow-up
            </button>
          )}
          {action === "draft" && f.status === "DRAFTED" && (
            <button type="button" style={ghostBtn} onClick={() => onOpenLead(f.leadId)}>
              Open the draft
            </button>
          )}
          {action === "resume" && (
            <button type="button" style={disabled(ghostBtn, busy)} disabled={busy} onClick={() => void run({ action: "pauseFollowUps", leadId: f.leadId, paused: false }, "Follow-ups resumed")}>
              Resume
            </button>
          )}
        </div>
      </div>
      <p style={hint}>
        Due {f.dueOn ? sgDayLabel(f.dueOn) : ""} · {STATUS[f.status] || f.status}
      </p>
    </li>
  );

  // One "Resume" per lead is enough: show only each paused lead's next step.
  const pausedOnce = paused.filter((f, i) => paused.findIndex((x) => x.leadId === f.leadId) === i);

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <section style={card} aria-label="How follow-ups work">
        <p style={hint}>
          Day 0 is the first message you approve for a lead. Follow-ups are then set for 1, 3, 7 and 14 days after it. If you fall behind, one follow-up covers the days you missed. When the buyer replies, that lead&apos;s follow-ups pause until you press Resume. NEXUS only drafts: every follow-up waits for your approval, and nothing is sent by NEXUS.
        </p>
      </section>
      {error && <Notice tone="error">{error}</Notice>}
      <section style={card} aria-label="Due today">
        <h2 style={h2}>Due today ({due.length})</h2>
        {items && due.length === 0 && <p style={hint}>Nothing is due today.</p>}
        {!items && !error && <p style={hint}>Loading...</p>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{due.map((f) => line(f, "draft"))}</ul>
      </section>
      <section style={card} aria-label="Paused">
        <h2 style={h2}>Paused because the buyer replied ({pausedOnce.length})</h2>
        {items && pausedOnce.length === 0 && <p style={hint}>No paused leads.</p>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{pausedOnce.map((f) => line(f, "resume"))}</ul>
      </section>
      <section style={card} aria-label="Coming up">
        <h2 style={h2}>Coming up ({later.length})</h2>
        {items && later.length === 0 && <p style={hint}>Nothing scheduled.</p>}
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{later.slice(0, 50).map((f) => line(f, "none"))}</ul>
      </section>
    </div>
  );
}
