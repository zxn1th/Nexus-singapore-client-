"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { NexusButton, NexusSwitch, useNexusToast } from "@/components/nexus/ui";

/** The same words everywhere the question is asked (first-run window, Getting started, Settings, desktop/README.md). */
export const USAGE_CONSENT_LABEL =
  "Help improve NEXUS: send anonymous usage steps (no names, files, messages or keys). You can change this in Settings → Privacy.";
const WHAT_IS_SENT =
  "Only steps like \"installed\", \"AI connected\" and \"tour step 2 done\", with the app version and a random id that is not tied to your license.";

interface ConsentState {
  available: boolean;
  answered: boolean;
  consent: boolean;
  consentAt: string | null;
  canChange: boolean;
}

async function loadConsent(): Promise<ConsentState | null> {
  const res = await fetch("/api/me/usage-consent", { cache: "no-store" });
  return res.ok ? ((await res.json()) as ConsentState) : null;
}

async function saveConsent(consent: boolean): Promise<ConsentState> {
  const res = await fetch("/api/me/usage-consent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ consent }),
  });
  const data = (await res.json().catch(() => ({}))) as ConsentState & { error?: string };
  if (!res.ok) throw new Error(data.error || "Could not save your answer. Try again.");
  return data;
}

function useConsent() {
  const [state, setState] = useState<ConsentState | null>(null);
  useEffect(() => {
    let live = true;
    loadConsent()
      .then((data) => live && setState(data))
      .catch(() => live && setState(null));
    return () => {
      live = false;
    };
  }, []);
  return [state, setState] as const;
}

/** Getting started: asks once, only an owner who never answered. Closing it counts as "No thanks". */
export function UsageConsentCard() {
  const [state, setState] = useConsent();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!state || !state.available || !state.canChange || state.answered) return null;

  const answer = async (consent: boolean) => {
    setBusy(true);
    setError("");
    try {
      setState(await saveConsent(consent));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Help improve NEXUS"
      style={{
        position: "relative",
        padding: "18px 44px 18px 20px",
        marginBottom: "20px",
        borderRadius: "16px",
        background: "rgba(178, 161, 226, 0.08)",
        border: "1px solid rgba(178, 161, 226, 0.3)",
        color: "#fff",
        fontSize: "14px",
        lineHeight: 1.6,
      }}
    >
      <button
        type="button"
        aria-label="Close (same as No thanks)"
        disabled={busy}
        onClick={() => void answer(false)}
        style={{ position: "absolute", top: "12px", right: "12px", background: "transparent", border: "none", color: "#a494ba", cursor: "pointer", padding: "4px" }}
      >
        <X size={16} />
      </button>
      <strong style={{ display: "block", marginBottom: "4px" }}>{USAGE_CONSENT_LABEL}</strong>
      <span>{WHAT_IS_SENT}</span>
      {error && (
        <p role="alert" style={{ color: "#ff8a80", margin: "8px 0 0" }}>
          {error}
        </p>
      )}
      <div style={{ display: "flex", gap: "10px", marginTop: "12px", flexWrap: "wrap" }}>
        <NexusButton variant="primary" size="sm" disabled={busy} onClick={() => void answer(true)}>
          Yes
        </NexusButton>
        <NexusButton variant="ghost" size="sm" disabled={busy} onClick={() => void answer(false)}>
          No thanks
        </NexusButton>
      </div>
    </section>
  );
}

/** Settings: the switch to change the answer later. Saves straight away. */
export function UsageConsentSetting() {
  const [state, setState] = useConsent();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { addToast } = useNexusToast();

  if (!state || !state.available) return null;

  const change = async (consent: boolean) => {
    setBusy(true);
    setError("");
    try {
      setState(await saveConsent(consent));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      addToast({ type: "error", title: "Save Failed", description: message });
    } finally {
      setBusy(false);
    }
  };

  const answeredOn = state.consentAt ? new Date(state.consentAt).toLocaleDateString() : null;

  return (
    <section className="account-security">
      <h2>Privacy</h2>
      <div className="preference-row">
        <label htmlFor="usage-consent-switch">{USAGE_CONSENT_LABEL}</label>
        <NexusSwitch
          id="usage-consent-switch"
          checked={state.consent}
          disabled={busy || !state.canChange}
          onChange={(checked) => void change(checked)}
        />
      </div>
      <p className="auth-hint">
        {WHAT_IS_SENT} {state.consent ? "On" : "Off"}
        {answeredOn ? ` since ${answeredOn}.` : " (you have not answered yet)."}
        {!state.canChange && " Only the owner of this NEXUS can change it."}
      </p>
      {error && (
        <p className="auth-message" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
