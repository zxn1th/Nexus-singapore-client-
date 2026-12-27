"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Workflow } from "lucide-react";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import { CHANNEL_OPTIONS, MAX_TIME_SINKS, TEAM_OPTIONS, TIME_SINK_OPTIONS, TRADE_OPTIONS, type SetupAnswersValue } from "@/lib/nexus/systems/rules";
import type { SystemsPageView } from "@/lib/nexus/systems/service";
import s from "./systems.module.css";

/**
 * The 4 setup questions (UX design section 2), one per screen. Answers are saved after each step,
 * so closing the window loses nothing. Step 4's button asks the user's own AI to draft the 8 parts.
 */

type Answers = SetupAnswersValue;
type Outcome = "AI" | "NO_AI" | "AI_FAILED";
type Phase = "ask" | "drafting" | "no_ai" | "failed" | "confirm";

interface Props {
  workspaceId: string;
  initial?: Partial<Answers>;
  /** Systems already exist: the last step asks before drafting again. */
  hasSystems: boolean;
  onDone: (view: SystemsPageView) => void;
  onStandard: () => void;
  onCancel: () => void;
}

const STEPS = 4;

export default function SetupFlow({ workspaceId, initial, hasSystems, onDone, onStandard, onCancel }: Props) {
  const { addToast } = useNexusToast();
  const base = `/api/workspaces/${workspaceId}/systems`;
  const [step, setStep] = useState(1);
  const [phase, setPhase] = useState<Phase>("ask");
  const [answers, setAnswers] = useState<Answers>({
    trade: (initial?.trade as Answers["trade"]) || "Something else",
    sells: initial?.sells || "",
    team: (initial?.team as Answers["team"]) || "Just me",
    channels: (initial?.channels as Answers["channels"]) || [],
    timeSinks: initial?.timeSinks || [],
  });
  const [picked, setPicked] = useState<boolean>(Boolean(initial?.trade));
  const set = (patch: Partial<Answers>) => setAnswers((a) => ({ ...a, ...patch }));

  const post = async (body: unknown) => {
    const res = await fetch(`${base}/setup`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { error?: string; outcome?: Outcome; view?: SystemsPageView };
    // A 403 is only a permission problem when the server says so (it can also be a stale page).
    if (!res.ok) throw new Error(res.status === 403 && /permission/i.test(data.error || "") ? "Only the workspace owner or an admin can set this up." : data.error || "Not saved.");
    return data as { outcome?: Outcome; view: SystemsPageView };
  };

  /** Saves the answers so far, quietly. */
  const saveStep = () => post({ answers, draft: false }).catch((err: Error) => addToast({ type: "error", title: "Not saved", description: err.message }));

  const next = () => {
    void saveStep();
    setStep((n) => Math.min(STEPS, n + 1));
  };

  const draft = async () => {
    setPhase("drafting");
    try {
      const res = await post({ answers, draft: true });
      if (res.outcome === "NO_AI") return setPhase("no_ai");
      if (res.outcome === "AI_FAILED") return setPhase("failed");
      addToast({ type: "success", title: "Your Business Systems are ready", description: "Tick the weekly checklist as you go. It resets every Monday." });
      onDone(res.view);
    } catch (err) {
      setPhase("ask");
      addToast({ type: "error", title: "Not saved", description: (err as Error).message });
    }
  };

  const option = (key: string, label: string, checked: boolean, onChange: () => void, type: "radio" | "checkbox", disabled = false) => (
    <label key={key} className={`${s.option} ${checked ? s.optionOn : ""}`} style={disabled ? { opacity: 0.5 } : undefined}>
      <input type={type} name={type === "radio" ? `q${step}` : undefined} checked={checked} disabled={disabled} onChange={onChange} />
      <span>{label}</span>
    </label>
  );

  if (phase === "drafting") {
    return (
      <section className={`${s.card} ${s.setupCard}`} aria-busy="true" aria-live="polite">
        <h2 className={s.h2} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <Loader2 size={16} className="spin" aria-hidden="true" /> NEXUS is drafting your 8 systems...
        </h2>
        <p className={s.muted}>It uses your 4 answers. Please keep this window open.</p>
        <NexusButton variant="ghost" size="sm" onClick={() => setPhase("ask")}>
          Cancel
        </NexusButton>
      </section>
    );
  }
  if (phase === "no_ai" || phase === "failed") {
    return (
      <section className={`${s.card} ${s.setupCard}`} role="alert">
        <h2 className={s.h2}>{phase === "no_ai" ? "NEXUS needs an AI connection to draft this." : "NEXUS couldn't draft your systems."}</h2>
        <p className={s.muted}>
          {phase === "no_ai"
            ? "Set one up in AI Setup, or start from the standard version and edit it yourself."
            : "Your answers are saved. Try again, or start from the standard version."}
        </p>
        <div className={s.actions}>
          {phase === "no_ai" ? (
            <Link href={`/app/w/${workspaceId}/ai`} className={`nexus-btn nexus-btn-primary nexus-btn-sm ${s.btnLink}`}>
              <span className="nexus-btn-content">Open AI Setup</span>
            </Link>
          ) : (
            <NexusButton variant="primary" size="sm" onClick={() => void draft()}>
              Try again
            </NexusButton>
          )}
          <NexusButton variant="ghost" size="sm" onClick={onStandard}>
            Use the standard version
          </NexusButton>
        </div>
      </section>
    );
  }
  if (phase === "confirm") {
    return (
      <section className={`${s.card} ${s.setupCard}`} role="alertdialog" aria-label="Draft again from new answers?">
        <h2 className={s.h2}>Draft again from new answers?</h2>
        <p className={s.muted}>Your edits and checklist ticks stay. NEXUS only redrafts the parts you haven&apos;t changed.</p>
        <div className={s.actions}>
          <NexusButton variant="primary" size="sm" onClick={() => void draft()}>
            Draft again
          </NexusButton>
          <NexusButton variant="ghost" size="sm" onClick={() => setPhase("ask")}>
            Cancel
          </NexusButton>
        </div>
      </section>
    );
  }

  const canNext = step !== 1 || picked;
  return (
    <section className={`${s.card} ${s.setupCard}`} aria-label="Set up your Business Systems">
      <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "baseline" }}>
        <h2 className={s.h2} style={{ display: "flex", gap: "8px", alignItems: "center", margin: 0 }}>
          <Workflow size={16} color="#4ecdc4" aria-hidden="true" /> Set up your Business Systems
        </h2>
        <span className={s.small}>
          Step {step} of {STEPS}
        </span>
      </div>
      <p className={s.muted}>Answer 4 quick questions. NEXUS drafts how your business runs in 8 parts. You can change anything after.</p>
      <div className={s.progress} style={{ margin: "8px 0 16px" }} role="progressbar" aria-label="Setup progress" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step}>
        <div className={s.progressFill} style={{ width: `${(step / STEPS) * 100}%` }} />
      </div>

      {step === 1 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.h2}>What does your business do?</legend>
          <p className={s.small}>Pick the closest one.</p>
          <div className={s.optionGrid}>
            {TRADE_OPTIONS.map((t) =>
              option(t, t, picked && answers.trade === t, () => {
                set({ trade: t });
                setPicked(true);
              }, "radio")
            )}
          </div>
          <label className={s.small} htmlFor="bs-sells" style={{ display: "block", marginBottom: "4px", color: "#cbd5e1" }}>
            In one line, what do you sell?
          </label>
          <input id="bs-sells" className={s.input} maxLength={200} placeholder='e.g. "Home renovation for HDB flats"' value={answers.sells} onChange={(e) => set({ sells: e.target.value })} />
        </fieldset>
      )}
      {step === 2 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.h2}>Who works in the business?</legend>
          <p className={s.small}>Count yourself too.</p>
          <div className={s.optionGrid}>{TEAM_OPTIONS.map((t) => option(t, t, answers.team === t, () => set({ team: t }), "radio"))}</div>
        </fieldset>
      )}
      {step === 3 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.h2}>How do customers find you?</legend>
          <p className={s.small}>Pick all that apply.</p>
          <div className={s.optionGrid}>
            {CHANNEL_OPTIONS.map((c) => {
              const on = answers.channels.includes(c);
              return option(c, c, on, () => set({ channels: on ? answers.channels.filter((x) => x !== c) : [...answers.channels, c] }), "checkbox");
            })}
          </div>
        </fieldset>
      )}
      {step === 4 && (
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={s.h2}>What takes most of your time right now?</legend>
          <p className={s.small}>Pick up to 2. NEXUS will start you there.</p>
          <div className={s.optionGrid}>
            {TIME_SINK_OPTIONS.map(({ label }) => {
              const on = answers.timeSinks.includes(label);
              const full = !on && answers.timeSinks.length >= MAX_TIME_SINKS;
              return option(label, label, on, () => set({ timeSinks: on ? answers.timeSinks.filter((x) => x !== label) : [...answers.timeSinks, label] }), "checkbox", full);
            })}
          </div>
          <p className={s.small}>Your answers are kept on this PC. To write the draft, NEXUS sends them to the AI you connected in AI Setup.</p>
        </fieldset>
      )}

      <div className={s.actions}>
        {step > 1 && (
          <NexusButton variant="ghost" size="sm" onClick={() => setStep((n) => n - 1)}>
            Back
          </NexusButton>
        )}
        <NexusButton variant="ghost" size="sm" className={s.actionsRight} onClick={hasSystems ? onCancel : onStandard}>
          {hasSystems ? "Cancel" : "Skip setup"}
        </NexusButton>
        {step < STEPS ? (
          <NexusButton variant="primary" size="sm" disabled={!canNext} onClick={next}>
            Next
          </NexusButton>
        ) : (
          <NexusButton variant="primary" size="sm" onClick={() => (hasSystems ? setPhase("confirm") : void draft())}>
            Draft my 8 systems
          </NexusButton>
        )}
      </div>
    </section>
  );
}
