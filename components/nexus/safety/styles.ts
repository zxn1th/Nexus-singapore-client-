import type { CSSProperties } from "react";

/** Shared inline styles for the Site Safety page, matching the Today page. */

export const card: CSSProperties = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };

export const input: CSSProperties = {
  background: "rgba(2, 6, 23, 0.6)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "8px",
  color: "#e2e8f0",
  fontSize: "13px",
  padding: "7px 9px",
  width: "100%",
  boxSizing: "border-box",
  fontFamily: "inherit",
};

export const label: CSSProperties = { display: "flex", flexDirection: "column", gap: "5px", fontSize: "12px", color: "#94a3b8", minWidth: 0 };

export const grid: CSSProperties = { display: "grid", gap: "12px", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" };

export const hint: CSSProperties = { fontSize: "12px", color: "#94a3b8", lineHeight: 1.55, margin: 0 };

export const link: CSSProperties = { color: "#4ecdc4", textDecoration: "underline", textUnderlineOffset: "3px" };

export const FLAG_COLOR = { ok: "#94a3b8", soon: "#fbbf24", overdue: "#f87171" } as const;

export const BAND_COLOR = { LOW: "#34d399", MEDIUM: "#fbbf24", HIGH: "#f87171" } as const;
