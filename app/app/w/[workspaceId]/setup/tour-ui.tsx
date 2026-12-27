"use client";

import type { CSSProperties, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";

export const TOUR_COLORS = {
  teal: "#4ecdc4",
  gold: "#dfb271",
  red: "#f87171",
  purple: "#b4a2f5",
  muted: "rgba(255, 255, 255, 0.6)",
};

export const linkButtonStyle: CSSProperties = { textDecoration: "none", display: "inline-flex" };

export function TourPanel({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section
      style={{
        background: "rgba(14, 15, 24, 0.6)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        borderRadius: "16px",
        padding: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "16px",
      }}
    >
      <div>
        <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#fff", margin: "0 0 6px" }}>{title}</h2>
        {intro && <p style={{ fontSize: "14px", color: TOUR_COLORS.muted, margin: 0, lineHeight: 1.6 }}>{intro}</p>}
      </div>
      {children}
    </section>
  );
}

export function SubStep({ number, title, done, children }: { number: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
      <span
        aria-hidden="true"
        style={{
          minWidth: "24px",
          height: "24px",
          borderRadius: "50%",
          background: done ? "rgba(78, 205, 196, 0.15)" : "rgba(180, 162, 245, 0.15)",
          color: done ? TOUR_COLORS.teal : TOUR_COLORS.purple,
          fontSize: "12px",
          fontWeight: 700,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {done ? <CheckCircle2 size={14} /> : number}
      </span>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "10px" }}>
        <h3 style={{ fontSize: "14px", fontWeight: 600, color: "#fff", margin: "2px 0 0" }}>{title}</h3>
        {children}
      </div>
    </div>
  );
}

type Tone = "info" | "success" | "warning" | "error";

const TONES: Record<Tone, { bg: string; border: string; color: string; Icon: typeof Info }> = {
  info: { bg: "rgba(180, 162, 245, 0.08)", border: "rgba(180, 162, 245, 0.3)", color: TOUR_COLORS.purple, Icon: Info },
  success: { bg: "rgba(78, 205, 196, 0.08)", border: "rgba(78, 205, 196, 0.3)", color: TOUR_COLORS.teal, Icon: CheckCircle2 },
  warning: { bg: "rgba(223, 178, 113, 0.08)", border: "rgba(223, 178, 113, 0.35)", color: TOUR_COLORS.gold, Icon: AlertTriangle },
  error: { bg: "rgba(248, 113, 113, 0.08)", border: "rgba(248, 113, 113, 0.3)", color: TOUR_COLORS.red, Icon: AlertTriangle },
};

export function Notice({ tone = "info", title, children }: { tone?: Tone; title?: string; children?: ReactNode }) {
  const t = TONES[tone];
  return (
    <div
      role={tone === "error" || tone === "warning" ? "alert" : "status"}
      style={{
        padding: "12px 14px",
        borderRadius: "10px",
        background: t.bg,
        border: `1px solid ${t.border}`,
        fontSize: "13px",
        lineHeight: 1.55,
        color: "rgba(255, 255, 255, 0.85)",
      }}
    >
      {title && (
        <strong style={{ display: "flex", alignItems: "center", gap: "6px", color: t.color, marginBottom: children ? "4px" : 0 }}>
          <t.Icon size={14} />
          {title}
        </strong>
      )}
      {children}
    </div>
  );
}

/** Long text from the AI, kept as written (line breaks preserved). */
export function AnswerBox({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        whiteSpace: "pre-wrap",
        fontSize: "13.5px",
        lineHeight: 1.6,
        color: "#fff",
        padding: "14px 16px",
        borderRadius: "10px",
        background: "rgba(255, 255, 255, 0.04)",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        maxHeight: "420px",
        overflowY: "auto",
        overflowWrap: "anywhere",
      }}
    >
      {children}
    </div>
  );
}
