"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, Check, ShieldCheck, Sun } from "lucide-react";
import { NexusButton, NexusInput } from "@/components/nexus/ui";
import { useDailyBrief } from "@/components/nexus/useDailyBrief";
import { isValidBriefTime } from "@/lib/nexus/brief/rules";
import {
  APPROVALS_EXPLAINER,
  APPROVAL_EXAMPLE,
  AUTOMATION_INTRO,
  BRIEF_TOUR_OPTION,
  automationMode,
  isValidSlotTime,
  type SetupProgress,
  type TourStepId,
} from "@/lib/ai/setup-tour";
import { getJson, postJson, saveTourProgress } from "./tour-api";
import { Notice, TourPanel, TOUR_COLORS, linkButtonStyle } from "./tour-ui";

interface StepProps {
  workspaceId: string;
  progress: SetupProgress;
  onProgress: (progress: SetupProgress) => void;
}

function useCompleteStep(workspaceId: string, onProgress: (p: SetupProgress) => void) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const complete = async (id: TourStepId) => {
    setSaving(true);
    setFailed(false);
    const saved = await saveTourProgress(workspaceId, { complete: [id] }).catch(() => null);
    if (saved) onProgress(saved);
    else setFailed(true);
    setSaving(false);
  };
  return { saving, failed, complete };
}

function DoneButton({ done, saving, onClick, label }: { done: boolean; saving: boolean; onClick: () => void; label: string }) {
  if (done) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px", color: TOUR_COLORS.teal }}>
        <Check size={14} /> Done
      </span>
    );
  }
  return (
    <NexusButton variant="primary" onClick={onClick} loading={saving} icon={<Check size={14} />}>
      {label}
    </NexusButton>
  );
}

function ExampleBadge({ text }: { text: string }) {
  return (
    <span
      style={{
        alignSelf: "flex-start",
        fontSize: "10.5px",
        fontWeight: 700,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        padding: "3px 8px",
        borderRadius: "4px",
        background: "rgba(223, 178, 113, 0.15)",
        color: TOUR_COLORS.gold,
        border: "1px solid rgba(223, 178, 113, 0.35)",
      }}
    >
      {text}
    </span>
  );
}

const exampleCardStyle = {
  display: "flex",
  flexDirection: "column" as const,
  gap: "8px",
  padding: "16px",
  borderRadius: "12px",
  border: "1px dashed rgba(223, 178, 113, 0.4)",
  background: "rgba(255, 255, 255, 0.02)",
  fontSize: "13px",
  color: "rgba(255, 255, 255, 0.85)",
};

export function TourApprovalsStep({ workspaceId, progress, onProgress }: StepProps) {
  const [pending, setPending] = useState<number | null>(null);
  const { saving, failed, complete } = useCompleteStep(workspaceId, onProgress);
  const approvalsHref = `/app/w/${workspaceId}/approvals`;

  useEffect(() => {
    let cancelled = false;
    getJson<{ pendingCount?: number }>(`/api/workspaces/${workspaceId}/approvals?status=PENDING`)
      .then((r) => !cancelled && setPending(r.ok && typeof r.data.pendingCount === "number" ? r.data.pendingCount : 0))
      .catch(() => !cancelled && setPending(0));
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  return (
    <TourPanel title="See approvals" intro={APPROVALS_EXPLAINER}>
      {pending === null ? (
        <p style={{ fontSize: "13px", color: TOUR_COLORS.muted, margin: 0 }}>Checking for anything waiting...</p>
      ) : pending > 0 ? (
        <Notice tone="warning" title={`${pending} action${pending === 1 ? " is" : "s are"} waiting for you`}>
          <Link href={approvalsHref} style={{ color: TOUR_COLORS.teal, fontWeight: 600 }}>
            Open Approvals to check {pending === 1 ? "it" : "them"}
          </Link>
        </Notice>
      ) : (
        <div style={exampleCardStyle} aria-label="Example approval, nothing will be sent">
          <ExampleBadge text={APPROVAL_EXAMPLE.label} />
          <strong style={{ display: "flex", alignItems: "center", gap: "6px", color: "#fff" }}>
            <ShieldCheck size={14} color={TOUR_COLORS.teal} />
            {APPROVAL_EXAMPLE.agent} wants to: {APPROVAL_EXAMPLE.action}
          </strong>
          <span>{APPROVAL_EXAMPLE.summary}</span>
          <span style={{ display: "flex", gap: "8px" }} aria-hidden="true">
            <span style={{ padding: "4px 12px", borderRadius: "6px", background: "rgba(78, 205, 196, 0.12)", color: TOUR_COLORS.teal }}>Approve</span>
            <span style={{ padding: "4px 12px", borderRadius: "6px", background: "rgba(248, 113, 113, 0.12)", color: TOUR_COLORS.red }}>Reject</span>
          </span>
          <span style={{ fontSize: "12px", color: TOUR_COLORS.muted }}>
            Nothing is waiting in your workspace right now. Real requests appear in Approvals in the menu.
          </span>
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <DoneButton done={Boolean(progress.steps.approvals)} saving={saving} onClick={() => complete("approvals")} label="Got it" />
        <Link href={approvalsHref} className="nexus-btn nexus-btn-ghost nexus-btn-md" style={linkButtonStyle}>
          <span className="nexus-btn-content">Open Approvals</span>
        </Link>
      </div>
      {failed && <Notice tone="error" title="Couldn't save your progress">Check you&apos;re online and press the button again.</Notice>}
    </TourPanel>
  );
}

/** The automation that works with nothing connected: the daily "Today" brief. */
function TourBriefOption({ workspaceId, onDone }: { workspaceId: string; onDone: () => Promise<void> }) {
  const { data, loadError, busy, save } = useDailyBrief(workspaceId);
  const [time, setTime] = useState(BRIEF_TOUR_OPTION.defaultTime);
  const [error, setError] = useState<string | null>(null);
  const todayHref = `/app/w/${workspaceId}/today`;

  const turnOn = async () => {
    if (!isValidBriefTime(time)) return;
    setError(null);
    try {
      await save({ enabled: true, time });
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't switch it on. Try again.");
    }
  };

  if (loadError) return <Notice tone="error" title="Couldn't load your daily brief">Check you&apos;re online and open this step again.</Notice>;
  if (!data) return <p style={{ fontSize: "13px", color: TOUR_COLORS.muted, margin: 0 }}>Checking your daily brief...</p>;
  if (data.settings.enabled) {
    return (
      <Notice tone="success" title="Your daily brief is on">
        NEXUS writes it every day at {data.settings.time} (Singapore time).{" "}
        <Link href={todayHref} style={{ color: TOUR_COLORS.teal, fontWeight: 600 }}>
          Open Today
        </Link>
      </Notice>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void turnOn();
      }}
      style={{ display: "flex", flexDirection: "column", gap: "10px" }}
    >
      <strong style={{ display: "flex", alignItems: "center", gap: "6px", color: "#fff", fontSize: "14px" }}>
        <Sun size={15} color={TOUR_COLORS.gold} /> {BRIEF_TOUR_OPTION.title}
      </strong>
      <p style={{ fontSize: "13.5px", color: "rgba(255, 255, 255, 0.85)", margin: 0 }}>{BRIEF_TOUR_OPTION.summary}</p>
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
        <div style={{ width: "140px" }}>
          <NexusInput label="Time each day" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <NexusButton type="submit" variant="primary" loading={busy} disabled={!isValidBriefTime(time)} icon={<Sun size={14} />}>
          Turn on my daily brief
        </NexusButton>
      </div>
      {error && <Notice tone="error" title="Not switched on">{error}</Notice>}
    </form>
  );
}

interface SlotsReply {
  slots?: Array<{ id: string; account: string; time: string; trial: boolean }>;
  accounts?: string[];
  error?: string;
}

export function TourAutomationStep({ workspaceId, progress, onProgress }: StepProps) {
  const [data, setData] = useState<SlotsReply | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [account, setAccount] = useState("");
  const [time, setTime] = useState("19:30");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const { saving, failed, complete } = useCompleteStep(workspaceId, onProgress);
  const base = `/api/workspaces/${workspaceId}`;
  const done = Boolean(progress.steps.automation);

  useEffect(() => {
    let cancelled = false;
    getJson<SlotsReply>(`${base}/reels/slots`)
      .then((r) => {
        if (cancelled) return;
        if (!r.ok) return setLoadFailed(true);
        setData(r.data);
        setAccount(r.data.accounts?.[0] || "");
      })
      .catch(() => !cancelled && setLoadFailed(true));
    return () => {
      cancelled = true;
    };
  }, [base]);

  const mode = data ? automationMode(data) : null;

  const addSlot = async () => {
    if (!account || !isValidSlotTime(time)) return;
    setAdding(true);
    setAddError(null);
    try {
      const reply = await postJson<{ slot?: unknown; error?: string }>(`${base}/reels/slots`, { account, time, trial: false });
      if (!reply.ok) {
        setAddError(reply.status === 403 ? "Only the workspace owner or an admin can set posting times." : reply.data.error || "Couldn't save that time. Try again.");
        return;
      }
      setData((prev) => ({ ...prev, slots: [...(prev?.slots || []), { id: "new", account, time, trial: false }] }));
      await complete("automation");
    } catch {
      setAddError("Couldn't reach NEXUS. Check you're online and try again.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <TourPanel title="Set one automation" intro={AUTOMATION_INTRO}>
      <TourBriefOption workspaceId={workspaceId} onDone={() => complete("automation")} />

      <p style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: TOUR_COLORS.muted, margin: "8px 0 0" }}>
        Or post your Instagram reels on a schedule
      </p>

      {loadFailed && <Notice tone="error" title="Couldn't load your posting schedule">Check you&apos;re online and open this step again.</Notice>}

      {mode === "has-slots" && (
        <Notice tone="success" title="Your reels already post automatically">
          {(data?.slots || [])
            .filter((s) => !s.trial)
            .map((s) => `@${s.account} at ${s.time}`)
            .join(", ") || "You have trial posting times set."}{" "}
          (Singapore time, every day). Change them in Approvals, under the reels schedule.
        </Notice>
      )}

      {mode === "can-add" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!adding) addSlot();
          }}
          style={{ display: "flex", flexDirection: "column", gap: "10px" }}
        >
          <p style={{ fontSize: "13.5px", color: "#fff", margin: 0 }}>
            Pick a daily time and NEXUS will post the next reel from your reels library then (Singapore time). Add videos under Second Brain, Reels.
          </p>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px", color: TOUR_COLORS.muted }}>
              Instagram account
              <select
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                style={{ padding: "9px 12px", borderRadius: "8px", background: "rgba(255, 255, 255, 0.05)", border: "1px solid rgba(255, 255, 255, 0.15)", color: "#fff", fontSize: "13px" }}
              >
                {(data?.accounts || []).map((a) => (
                  <option key={a} value={a} style={{ background: "#111" }}>
                    @{a}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ width: "140px" }}>
              <NexusInput label="Time each day" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            <NexusButton type="submit" variant="primary" loading={adding} disabled={!account || !isValidSlotTime(time)} icon={<CalendarClock size={14} />}>
              Set posting time
            </NexusButton>
          </div>
          {addError && <Notice tone="error" title="Not saved">{addError}</Notice>}
        </form>
      )}

      {mode === "no-instagram" && (
        <>
          <div style={exampleCardStyle} aria-label="Example posting schedule">
            <ExampleBadge text="Example — your schedule would look like this" />
            <strong style={{ display: "flex", alignItems: "center", gap: "6px", color: "#fff" }}>
              <CalendarClock size={14} color={TOUR_COLORS.teal} /> Reels posting schedule
            </strong>
            <span>@yourbakery: every day at 12:00 and 19:30 (Singapore time)</span>
            <span style={{ fontSize: "12px", color: TOUR_COLORS.muted }}>
              NEXUS takes the next video from your reels library, writes the caption with your AI and posts it at those times.
            </span>
          </div>
          <p style={{ fontSize: "13px", color: TOUR_COLORS.muted, margin: 0 }}>
            To use it, connect Instagram under Integrations in the menu, then set your times here or in Approvals.
          </p>
        </>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        {(mode === "no-instagram" || mode === "has-slots" || loadFailed || done) && (
          <DoneButton done={done} saving={saving} onClick={() => complete("automation")} label="I've read this" />
        )}
        {mode === "no-instagram" && (
          <Link href={`/app/w/${workspaceId}/connections`} className="nexus-btn nexus-btn-ghost nexus-btn-md" style={linkButtonStyle}>
            <span className="nexus-btn-content">Open Integrations</span>
          </Link>
        )}
      </div>
      {failed && <Notice tone="error" title="Couldn't save your progress">Check you&apos;re online and press the button again.</Notice>}
    </TourPanel>
  );
}
