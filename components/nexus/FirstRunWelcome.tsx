"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, X } from "lucide-react";
import { NexusMark } from "./Primitives";
import {
  NEED_OPTIONS,
  WELCOME_EVENT,
  cleanName,
  gmailConnectedFrom,
  phoneLinkedFrom,
  planFor,
  readSavedAnswers,
  stepHref,
  welcomeStorageKey,
  type EmailKind,
  type Need,
  type WelcomeAnswers,
} from "@/lib/nexus/welcome";
import { SUPPORT_TELEGRAM_URL } from "@/lib/nexus/help/page-help";

const QUESTIONS = 4;

/** Switches the morning summary on, keeping whatever time is already set (8am if never changed). */
async function switchOnBrief(workspaceId: string): Promise<boolean> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/brief`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: true }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStore(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private window: the welcome may show again next time, which is harmless.
  }
}

async function aiConnected(workspaceId: string): Promise<boolean> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/ai/providers`);
  if (!res.ok) throw new Error("check failed");
  const data = (await res.json()) as { connections?: unknown[] };
  return Array.isArray(data.connections) && data.connections.length > 0;
}

/** What is already set up, so the plan can leave those steps out. */
interface AlreadyDone {
  ai: boolean;
  phone: boolean;
  gmail: boolean;
}

/** Asks one part of the app for its state. A failed check counts as "not done", so the step just stays listed. */
async function readState(url: string): Promise<unknown> {
  const res = await fetch(url).catch(() => null);
  if (!res?.ok) return null;
  return res.json().catch(() => null);
}

async function alreadyDone(workspaceId: string, ai: boolean): Promise<AlreadyDone> {
  const base = `/api/workspaces/${encodeURIComponent(workspaceId)}`;
  const [brief, connectors] = await Promise.all([readState(`${base}/brief`), readState(`${base}/connectors`)]);
  return { ai, phone: phoneLinkedFrom(brief), gmail: gmailConnectedFrom(connectors) };
}

const choice = (active: boolean): React.CSSProperties => ({
  display: "flex",
  alignItems: "flex-start",
  gap: "12px",
  width: "100%",
  textAlign: "left",
  padding: "13px 14px",
  borderRadius: "10px",
  border: `1px solid ${active ? "rgba(78,205,196,0.7)" : "rgba(255,255,255,0.12)"}`,
  background: active ? "rgba(78,205,196,0.12)" : "rgba(255,255,255,0.02)",
  color: "#f1f5f9",
  cursor: "pointer",
  fontSize: "15px",
});

const tick = (active: boolean): React.CSSProperties => ({
  width: "20px",
  height: "20px",
  borderRadius: "6px",
  flexShrink: 0,
  marginTop: "1px",
  border: `1px solid ${active ? "#4ecdc4" : "rgba(255,255,255,0.3)"}`,
  background: active ? "#0f766e" : "transparent",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
});

const primary: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  padding: "11px 18px",
  borderRadius: "10px",
  background: "linear-gradient(135deg, #0f766e, #134e4a)",
  border: "1px solid rgba(78,205,196,0.5)",
  color: "#f0fdfa",
  fontWeight: 600,
  fontSize: "14px",
  cursor: "pointer",
};

/**
 * Shown the first time someone opens NEXUS with no AI connected: four plain questions, then a
 * short plan. "Getting started" in the menu opens it again (WELCOME_EVENT).
 */
export default function FirstRunWelcome({ workspaceId, userId, currentName }: { workspaceId: string; userId: string; currentName: string }) {
  const router = useRouter();
  const key = welcomeStorageKey(userId);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<WelcomeAnswers>({ name: currentName, needs: [], email: "none", telegram: false });
  const [done, setDone] = useState<AlreadyDone>({ ai: false, phone: false, gmail: false });
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const openAt = useCallback(
    (saved: WelcomeAnswers | null, state: AlreadyDone) => {
      setDone(state);
      if (saved) {
        setAnswers(saved);
        setStep(QUESTIONS);
      } else {
        setStep(0);
      }
      setOpen(true);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const saved = readSavedAnswers(readStore(key));
    if (!saved) {
      aiConnected(workspaceId)
        .then((ai) => (ai ? null : alreadyDone(workspaceId, false)))
        .then((state) => {
          if (!cancelled && state) openAt(null, state);
        })
        .catch(() => {
          // If the check fails, don't block the home screen with the welcome.
        });
    }
    const onOpen = () => {
      aiConnected(workspaceId)
        .catch(() => false)
        .then((ai) => alreadyDone(workspaceId, ai))
        .then((state) => openAt(readSavedAnswers(readStore(key)), state));
    };
    window.addEventListener(WELCOME_EVENT, onOpen);
    return () => {
      cancelled = true;
      window.removeEventListener(WELCOME_EVENT, onOpen);
    };
  }, [key, workspaceId, openAt]);

  const toggleNeed = (n: Need) =>
    setAnswers((a) => ({ ...a, needs: a.needs.includes(n) ? a.needs.filter((x) => x !== n) : [...a.needs, n] }));

  const finish = async () => {
    setSaving(true);
    const problems: string[] = [];
    const name = cleanName(answers.name);
    if (name && name !== currentName) {
      const res = await fetch("/api/me/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName: name }) }).catch(() => null);
      if (!res?.ok) problems.push("your name");
    }
    if (answers.needs.includes("brief")) {
      if (!(await switchOnBrief(workspaceId))) problems.push("the morning summary");
    }
    writeStore(key, JSON.stringify({ ...answers, name }));
    setNote(problems.length ? `NEXUS couldn't save ${problems.join(" and ")}. You can set it later.` : null);
    setSaving(false);
    setStep(QUESTIONS);
    router.refresh();
  };

  if (!open) return null;

  const plan = planFor(answers, { aiConnected: done.ai, phoneLinked: done.phone, gmailConnected: done.gmail, supportUrl: SUPPORT_TELEGRAM_URL });
  const close = () => {
    if (!readStore(key)) writeStore(key, JSON.stringify({ ...answers, name: cleanName(answers.name) }));
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to NEXUS"
      style={{ position: "fixed", inset: 0, zIndex: 9980, background: "rgba(4,5,9,0.82)", backdropFilter: "blur(6px)", display: "grid", placeItems: "center", padding: "16px" }}
    >
      <div style={{ width: "min(520px, 100%)", maxHeight: "92dvh", overflowY: "auto", borderRadius: "16px", border: "1px solid rgba(255,255,255,0.12)", background: "#0d0f16", boxShadow: "0 24px 70px rgba(0,0,0,0.6)", padding: "24px", color: "#e5e7eb" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px" }}>
          <span style={{ display: "flex", alignItems: "center", gap: "10px", fontWeight: 600, letterSpacing: ".2em", fontSize: "13px", color: "#c4b5fd" }}>
            <NexusMark size={22} /> NEXUS
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {step < QUESTIONS && <span style={{ fontSize: "12px", color: "#94a3b8" }}>Question {step + 1} of {QUESTIONS}</span>}
            <button type="button" onClick={close} aria-label="Close" title="Skip for now" style={{ color: "#94a3b8", cursor: "pointer" }}>
              <X size={18} />
            </button>
          </span>
        </div>

        {step === 0 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (cleanName(answers.name)) setStep(1);
            }}
          >
            <h2 style={{ fontSize: "22px", margin: "0 0 6px", color: "#f8fafc" }}>Hi! I&apos;m NEXUS, your helper.</h2>
            <p style={{ margin: "0 0 18px", color: "#94a3b8", fontSize: "14px" }}>Four quick questions and I&apos;ll set myself up for you. What should I call you?</p>
            <input
              autoFocus
              value={answers.name}
              onChange={(e) => setAnswers((a) => ({ ...a, name: e.target.value }))}
              maxLength={60}
              aria-label="Your name"
              placeholder="Your name"
              style={{ width: "100%", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.03)", color: "#f8fafc", fontSize: "16px", marginBottom: "18px" }}
            />
            <button type="submit" style={primary} disabled={!cleanName(answers.name)}>
              Next <ArrowRight size={15} />
            </button>
          </form>
        )}

        {step === 1 && (
          <div>
            <h2 style={{ fontSize: "20px", margin: "0 0 6px", color: "#f8fafc" }}>What do you want help with, {cleanName(answers.name)}?</h2>
            <p style={{ margin: "0 0 14px", color: "#94a3b8", fontSize: "14px" }}>Pick as many as you like.</p>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "18px" }}>
              {NEED_OPTIONS.map((o) => {
                const on = answers.needs.includes(o.id);
                return (
                  <button key={o.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggleNeed(o.id)} style={choice(on)}>
                    <span style={tick(on)}>{on && <Check size={13} />}</span>
                    <span>
                      <span style={{ display: "block", fontWeight: 600 }}>{o.label}</span>
                      <span style={{ display: "block", fontSize: "13px", color: "#94a3b8", marginTop: "2px" }}>{o.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <button type="button" style={primary} onClick={() => setStep(2)}>
              Next <ArrowRight size={15} />
            </button>
          </div>
        )}

        {step === 2 && (
          <div>
            <h2 style={{ fontSize: "20px", margin: "0 0 14px", color: "#f8fafc" }}>Which email do you use?</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "18px" }}>
              {([
                ["gmail", "Gmail"],
                ["outlook", "Outlook or Hotmail"],
                ["none", "Something else, or I don't need email help"],
              ] as Array<[EmailKind, string]>).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={answers.email === id} onClick={() => setAnswers((a) => ({ ...a, email: id }))} style={choice(answers.email === id)}>
                  <span style={{ ...tick(answers.email === id), borderRadius: "999px" }}>{answers.email === id && <Check size={13} />}</span>
                  <span style={{ fontWeight: 600 }}>{label}</span>
                </button>
              ))}
            </div>
            <button type="button" style={primary} onClick={() => setStep(3)}>
              Next <ArrowRight size={15} />
            </button>
          </div>
        )}

        {step === 3 && (
          <div>
            <h2 style={{ fontSize: "20px", margin: "0 0 6px", color: "#f8fafc" }}>Do you have Telegram on your phone?</h2>
            <p style={{ margin: "0 0 14px", color: "#94a3b8", fontSize: "14px" }}>With it, you can message NEXUS from your phone and get your morning summary there.</p>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "18px" }}>
              {([
                [true, "Yes, I have Telegram"],
                [false, "No, or not now"],
              ] as Array<[boolean, string]>).map(([id, label]) => (
                <button key={label} type="button" role="radio" aria-checked={answers.telegram === id} onClick={() => setAnswers((a) => ({ ...a, telegram: id }))} style={choice(answers.telegram === id)}>
                  <span style={{ ...tick(answers.telegram === id), borderRadius: "999px" }}>{answers.telegram === id && <Check size={13} />}</span>
                  <span style={{ fontWeight: 600 }}>{label}</span>
                </button>
              ))}
            </div>
            <button type="button" style={primary} onClick={() => void finish()} disabled={saving}>
              {saving ? "Setting up…" : "Show my plan"} <ArrowRight size={15} />
            </button>
          </div>
        )}

        {step === QUESTIONS && (
          <div>
            <h2 style={{ fontSize: "20px", margin: "0 0 6px", color: "#f8fafc" }}>Here&apos;s your plan{answers.name ? `, ${cleanName(answers.name)}` : ""}</h2>
            <p style={{ margin: "0 0 14px", color: "#94a3b8", fontSize: "14px" }}>Do them in order. You can come back to this any time from the menu, under Getting started.</p>
            {note && <p role="alert" style={{ color: "#fbbf24", fontSize: "13px", margin: "0 0 12px" }}>{note}</p>}
            <ol style={{ listStyle: "none", margin: "0 0 18px", padding: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
              {plan.map((s, i) => {
                const external = /^https?:\/\//.test(s.href);
                return (
                  <li key={s.id}>
                    <a
                      href={stepHref(s, workspaceId)}
                      target={external ? "_blank" : undefined}
                      rel={external ? "noopener noreferrer" : undefined}
                      onClick={(e) => {
                        if (external) return;
                        // Stay inside the app: close the plan at once and move without a full page reload.
                        e.preventDefault();
                        close();
                        router.push(stepHref(s, workspaceId));
                      }}
                      style={{ ...choice(i === 0 && !s.automatic), textDecoration: "none" }}
                    >
                      <span style={{ ...tick(Boolean(s.automatic)), borderRadius: "999px", fontSize: "12px", color: "#99f6e4" }}>{s.automatic ? <Check size={13} /> : i + 1}</span>
                      <span style={{ flex: 1 }}>
                        <span style={{ display: "block", fontWeight: 600 }}>{s.title}</span>
                        <span style={{ display: "block", fontSize: "13px", color: "#94a3b8", marginTop: "2px" }}>{s.detail}</span>
                      </span>
                      {!s.automatic && <ArrowRight size={15} style={{ color: "#4ecdc4", marginTop: "3px" }} />}
                    </a>
                  </li>
                );
              })}
              {plan.length === 0 && <li style={{ color: "#94a3b8", fontSize: "14px" }}>You&apos;re all set. Ask NEXUS anything from the chat.</li>}
            </ol>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button type="button" style={primary} onClick={close}>
                Done
              </button>
              <button type="button" onClick={() => setStep(0)} style={{ color: "#94a3b8", fontSize: "13px", cursor: "pointer" }}>
                Change my answers
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
