"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Lock,
  Sparkles,
  ClipboardPaste,
} from "lucide-react";
import { NexusButton, NexusInput } from "@/components/nexus/ui";
import type { FriendlyError, SetupProviderCard, SetupProviderType } from "@/lib/ai/setup-guide";
import { SETUP_PROVIDERS, getSetupProvider, keyFromClipboard } from "@/lib/ai/setup-guide";

export type WizardStep = "choose" | "key" | "paste" | "done" | "tour";

const TEAL = "#4ecdc4";
const GOLD = "#dfb271";
const RED = "#f87171";
const MUTED = "rgba(255, 255, 255, 0.6)";

const panelStyle: CSSProperties = {
  background: "rgba(14, 15, 24, 0.6)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "16px",
  padding: "24px",
};

const linkButtonStyle: CSSProperties = { textDecoration: "none", display: "inline-flex" };

function Panel({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <section style={{ ...panelStyle, ...style }}>{children}</section>;
}

function StepTitle({ number, title }: { number: number; title: string }) {
  return (
    <h2 style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "18px", fontWeight: 700, color: "#fff", margin: "0 0 8px" }}>
      <span
        aria-hidden="true"
        style={{
          width: "26px",
          height: "26px",
          borderRadius: "50%",
          background: "rgba(78, 205, 196, 0.15)",
          border: "1px solid rgba(78, 205, 196, 0.4)",
          color: TEAL,
          fontSize: "13px",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {number}
      </span>
      {title}
    </h2>
  );
}

const STEP_LABELS: Array<{ id: WizardStep; label: string }> = [
  { id: "choose", label: "Choose your AI" },
  { id: "key", label: "Get your key" },
  { id: "paste", label: "Paste and test" },
];

export function StepIndicator({ step }: { step: WizardStep }) {
  const current = step === "done" || step === "tour" ? STEP_LABELS.length : STEP_LABELS.findIndex((s) => s.id === step);
  return (
    <ol
      aria-label="Setup steps"
      style={{ display: "flex", flexWrap: "wrap", gap: "8px", listStyle: "none", padding: 0, margin: "0 0 24px" }}
    >
      {STEP_LABELS.map((s, i) => {
        const isDone = i < current;
        const isCurrent = i === current;
        return (
          <li
            key={s.id}
            aria-current={isCurrent ? "step" : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "6px 12px",
              borderRadius: "999px",
              fontSize: "12px",
              fontWeight: 600,
              background: isCurrent ? "rgba(78, 205, 196, 0.15)" : "rgba(255, 255, 255, 0.04)",
              border: `1px solid ${isCurrent ? "rgba(78, 205, 196, 0.4)" : "rgba(255, 255, 255, 0.08)"}`,
              color: isCurrent || isDone ? TEAL : MUTED,
            }}
          >
            {isDone ? <CheckCircle2 size={13} /> : <span>{i + 1}.</span>}
            {s.label}
          </li>
        );
      })}
    </ol>
  );
}

function CardRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ fontSize: "12.5px", lineHeight: 1.5, color: "rgba(255, 255, 255, 0.8)" }}>
      <strong style={{ display: "block", fontSize: "10.5px", letterSpacing: "0.08em", textTransform: "uppercase", color: MUTED }}>
        {label}
      </strong>
      {children}
    </div>
  );
}

export function ChooseStep({
  selected,
  onChoose,
  connectedAi,
  tourHref,
}: {
  selected: SetupProviderType | null;
  onChoose: (type: SetupProviderType) => void;
  connectedAi: { name: string; model: string | null } | null;
  tourHref: string;
}) {
  return (
    <Panel>
      <StepTitle number={1} title="Choose your AI" />
      <p style={{ fontSize: "14px", color: MUTED, margin: "0 0 20px", lineHeight: 1.6 }}>
        NEXUS needs an AI brain. You connect one with a key: a password that lets NEXUS use an AI service for you.
      </p>

      {connectedAi && (
        <div
          role="status"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "12px 16px",
            marginBottom: "20px",
            borderRadius: "10px",
            background: "rgba(78, 205, 196, 0.08)",
            border: "1px solid rgba(78, 205, 196, 0.3)",
            fontSize: "13px",
            color: "#fff",
          }}
        >
          <span>
            <CheckCircle2 size={14} color={TEAL} style={{ verticalAlign: "-2px", marginRight: "6px" }} />
            You already have an AI connected: <strong>{connectedAi.name}</strong>
            {connectedAi.model ? ` (${connectedAi.model})` : ""}. You can add another one below.
          </span>
          <Link href={tourHref} style={{ color: TEAL, fontWeight: 600, fontSize: "13px" }}>
            Skip to the tour
          </Link>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
        {SETUP_PROVIDERS.map((card) => {
          const isSelected = selected === card.type;
          return (
            <button
              key={card.type}
              type="button"
              onClick={() => onChoose(card.type)}
              aria-pressed={isSelected}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                textAlign: "left",
                padding: "18px",
                borderRadius: "14px",
                cursor: "pointer",
                background: isSelected ? "rgba(78, 205, 196, 0.1)" : "rgba(255, 255, 255, 0.03)",
                border: `1px solid ${isSelected ? "rgba(78, 205, 196, 0.5)" : "rgba(255, 255, 255, 0.1)"}`,
                color: "#fff",
                font: "inherit",
              }}
            >
              <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", width: "100%" }}>
                <span style={{ fontSize: "15px", fontWeight: 700 }}>{card.name}</span>
                {card.recommended && (
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "4px",
                      background: "rgba(78, 205, 196, 0.15)",
                      color: TEAL,
                      border: "1px solid rgba(78, 205, 196, 0.3)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    BEST FREE START
                  </span>
                )}
              </span>
              <CardRow label="Cost">{card.cost}</CardRow>
              <CardRow label="Good for">{card.goodFor}</CardRow>
              <CardRow label="Privacy">{card.privacy}</CardRow>
              {card.note && (
                <span style={{ fontSize: "12px", color: GOLD, lineHeight: 1.5 }}>
                  <AlertTriangle size={12} style={{ verticalAlign: "-1px", marginRight: "4px" }} />
                  {card.note}
                </span>
              )}
              <span style={{ marginTop: "auto", paddingTop: "4px", fontSize: "13px", fontWeight: 600, color: TEAL }}>
                Choose {card.name} <ArrowRight size={13} style={{ verticalAlign: "-2px" }} />
              </span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

export function GetKeyStep({
  card,
  onBack,
  onNext,
}: {
  card: SetupProviderCard;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <Panel>
      <StepTitle number={2} title={`Get your ${card.name} key`} />
      <p style={{ fontSize: "14px", color: MUTED, margin: "0 0 18px", lineHeight: 1.6 }}>
        Follow these steps on the {card.site.label} website. Keep this window open, you&apos;ll come back here to paste the key.
      </p>
      <a
        href={card.site.url}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "8px",
          padding: "12px 18px",
          borderRadius: "10px",
          background: "linear-gradient(135deg, #0f766e, #134e4a)",
          border: "1px solid rgba(78,205,196,0.5)",
          color: "#f0fdfa",
          fontWeight: 600,
          fontSize: "15px",
          textDecoration: "none",
          marginBottom: "20px",
        }}
      >
        <ExternalLink size={15} /> Open {card.type === "GEMINI" ? "Google" : card.site.label} for me
      </a>

      <ol style={{ listStyle: "none", padding: 0, margin: "0 0 20px", display: "flex", flexDirection: "column", gap: "12px" }}>
        {card.steps.map((text, i) => (
          <li key={i} style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
            <span
              aria-hidden="true"
              style={{
                minWidth: "24px",
                height: "24px",
                borderRadius: "50%",
                background: "rgba(180, 162, 245, 0.15)",
                color: "#b4a2f5",
                fontSize: "12px",
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {i + 1}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: "14px", color: "#fff", margin: "2px 0 8px", lineHeight: 1.5 }}>{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
        <NexusButton variant="primary" onClick={onNext} icon={<KeyRound size={14} />}>
          I have my key
        </NexusButton>
        <NexusButton variant="ghost" onClick={onBack} icon={<ArrowLeft size={14} />}>
          Choose a different AI
        </NexusButton>
      </div>
    </Panel>
  );
}

export interface PasteStepProps {
  card: SetupProviderCard;
  keyValue: string;
  choices: string[];
  onShowModels: () => void;
  selection: string;
  onSelectModel: (model: string) => void;
  onKeyChange: (value: string) => void;
  looksRight: boolean;
  detectedType: SetupProviderType | null;
  onSwitchCard: (type: SetupProviderType) => void;
  testing: boolean;
  progress: string | null;
  error: FriendlyError | null;
  onTest: () => void;
  onBack: () => void;
}

/** Reads a copied key from the clipboard, only if it looks like this provider's key. */
async function copiedKey(type: SetupProviderType): Promise<string | null> {
  try {
    return keyFromClipboard(type, await navigator.clipboard.readText());
  } catch {
    return null;
  }
}

export function PasteStep(props: PasteStepProps) {
  const { card, keyValue, looksRight, detectedType, testing, progress, error } = props;
  const { onKeyChange } = props;
  const prefixes = card.keyPrefixes.join(" or ");
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const latestKey = useRef(keyValue);
  useEffect(() => {
    latestKey.current = keyValue;
  }, [keyValue]);

  // If the key is already copied, fill it in so the person only has to press Test.
  useEffect(() => {
    if (keyValue.trim()) return;
    let cancelled = false;
    void copiedKey(card.type).then((k) => {
      // Only fill an empty box: never overwrite something the person typed meanwhile.
      if (!cancelled && k && !latestKey.current.trim()) {
        onKeyChange(k);
        setPasteNote("NEXUS found your copied key and filled it in. Now press Test my key.");
      }
    });
    return () => {
      cancelled = true;
    };
    // Only when this step opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.type]);

  const pasteNow = async () => {
    const k = await copiedKey(card.type);
    if (k) {
      onKeyChange(k);
      setPasteNote("Pasted. Now press Test my key.");
    } else {
      setPasteNote(`NEXUS couldn't find a copied key starting with ${prefixes}. Copy it again on the website, then press Paste my key.`);
    }
  };
  const detected = detectedType && detectedType !== card.type ? getSetupProvider(detectedType) : undefined;
  const showShapeWarning = keyValue.trim().length > 0 && !looksRight;

  return (
    <Panel>
      <StepTitle number={3} title="Paste and test" />
      <p style={{ fontSize: "14px", color: MUTED, margin: "0 0 18px", lineHeight: 1.6 }}>
        Paste the key you copied from {card.site.label}, then press Test. NEXUS checks it works before saving it.
      </p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!testing && looksRight) props.onTest();
        }}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        <NexusInput
          label={`Your ${card.name} key`}
          type="password"
          value={keyValue}
          onChange={(e) => props.onKeyChange(e.target.value)}
          placeholder={`Paste it here. It starts with ${prefixes}`}
          autoComplete="off"
          spellCheck={false}
          disabled={testing}
          helperText="The eye button shows the key so you can check it. Treat it like a password: don't share it."
        />

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          <NexusButton variant="secondary" size="sm" onClick={() => void pasteNow()} disabled={testing} icon={<ClipboardPaste size={14} />}>
            Paste my key
          </NexusButton>
          {pasteNote && (
            <span role="status" style={{ fontSize: "13px", color: MUTED }}>
              {pasteNote}
            </span>
          )}
        </div>

        {showShapeWarning && (
          <div
            role="alert"
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(223, 178, 113, 0.1)",
              border: "1px solid rgba(223, 178, 113, 0.35)",
              color: GOLD,
              fontSize: "13px",
              lineHeight: 1.5,
            }}
          >
            <AlertTriangle size={13} style={{ verticalAlign: "-2px", marginRight: "6px" }} />
            This doesn&apos;t look like a {card.name} key. {card.name} keys start with {prefixes}.
            {detected ? (
              <>
                {" "}It looks like a {detected.name} key. Switch cards to use it (the key stays filled in), or paste a {card.name} key instead.
                <div style={{ marginTop: "8px" }}>
                  <NexusButton size="sm" variant="secondary" onClick={() => props.onSwitchCard(detected.type)}>
                    Switch to {detected.name}
                  </NexusButton>
                </div>
              </>
            ) : (
              " Check you copied the whole key from the right website, then paste it again."
            )}
          </div>
        )}

        {card.type === "GEMINI" && (
          <div style={{ fontSize: "13px", color: MUTED, lineHeight: 1.55 }}>
            {props.choices.length === 0 && (
              <div style={{ marginBottom: 6 }}>
                <NexusButton type="button" variant="secondary" size="sm" disabled={testing || !looksRight} onClick={props.onShowModels}>
                  Choose a model
                </NexusButton>
              </div>
            )}
            {props.choices.length > 0 && (
              <label>
                Gemini model
                <select value={props.selection} disabled={testing} onChange={e => props.onSelectModel(e.target.value)}
                  style={{ display: "block", width: "100%", padding: 10, background: "#142032", color: "#fff", borderRadius: 8 }}>
                  <option value="">Automatic</option>
                  {props.choices.map(id => <option key={id} value={id}>{id}</option>)}
                </select>
              </label>
            )}
            {!props.selection && "Automatic setup can test up to two Flash Lite models if the first is unavailable. Only a model that replies will be saved."}
          </div>
        )}

        {error && !testing && (
          <div
            role="alert"
            style={{
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(248, 113, 113, 0.1)",
              border: "1px solid rgba(248, 113, 113, 0.3)",
              fontSize: "13px",
              lineHeight: 1.5,
            }}
          >
            <strong style={{ color: RED, display: "block", marginBottom: "4px" }}>{error.title}</strong>
            <span style={{ color: "rgba(255, 255, 255, 0.85)" }}>{error.nextStep}</span>
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          <NexusButton type="submit" variant="primary" loading={testing} disabled={!keyValue.trim() || !looksRight} icon={<Sparkles size={14} />}>
            Test my key
          </NexusButton>
          <NexusButton variant="ghost" onClick={props.onBack} disabled={testing} icon={<ArrowLeft size={14} />}>
            Back to the key steps
          </NexusButton>
          {testing && progress && (
            <span role="status" style={{ fontSize: "13px", color: MUTED }}>
              {progress}
            </span>
          )}
        </div>

        <p style={{ display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "12px", color: "rgba(255, 255, 255, 0.45)", margin: 0 }}>
          <Lock size={12} style={{ marginTop: "2px", flexShrink: 0 }} />
          NEXUS saves your key encrypted and only uses it to talk to {card.name}. It is never shown in full again.
        </p>
      </form>
    </Panel>
  );
}

export function SuccessStep({
  providerName,
  modelName,
  tourHref,
  aiSetupHref,
}: {
  providerName: string;
  modelName: string;
  tourHref: string;
  aiSetupHref: string;
}) {
  return (
    <Panel style={{ textAlign: "center", padding: "40px 24px" }}>
      <CheckCircle2 size={44} color={TEAL} style={{ margin: "0 auto 14px", display: "block" }} />
      <h2 style={{ fontSize: "22px", fontWeight: 700, color: "#fff", margin: "0 0 8px" }}>
        Your AI is connected ({modelName})
      </h2>
      <p style={{ fontSize: "14px", color: MUTED, margin: "0 auto 24px", maxWidth: "480px", lineHeight: 1.6 }}>
        NEXUS will use {providerName} for this workspace from now on. You can change it any time in AI Setup.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "10px" }}>
        <Link href={tourHref} className="nexus-btn nexus-btn-primary nexus-btn-md" style={linkButtonStyle}>
          <span className="nexus-btn-content">
            Start the tour
            <span className="nexus-btn-icon-slot nexus-btn-icon-right">
              <ArrowRight size={14} />
            </span>
          </span>
        </Link>
        <Link href={aiSetupHref} className="nexus-btn nexus-btn-ghost nexus-btn-md" style={linkButtonStyle}>
          <span className="nexus-btn-content">Open AI Setup</span>
        </Link>
      </div>
    </Panel>
  );
}
