import type { CSSProperties } from "react";

/** The Today page look: same card, headings, muted text and inputs. Dark only, like the rest of NEXUS. */
export const card: CSSProperties = { background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", padding: "18px" };
export const h2: CSSProperties = { fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "8px" };
export const h3: CSSProperties = { fontSize: "13px", fontWeight: 600, color: "#f8fafc", margin: "14px 0 6px" };
export const muted: CSSProperties = { fontSize: "12.5px", color: "#94a3b8", lineHeight: 1.55, margin: "6px 0 0" };
export const body: CSSProperties = { fontSize: "13px", color: "#cbd5e1", lineHeight: 1.6, margin: "6px 0 0", wordBreak: "break-word" };
export const warn: CSSProperties = { ...muted, color: "#fbbf24", display: "flex", gap: "6px", alignItems: "flex-start" };
export const input: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: "rgba(2, 6, 23, 0.6)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: "8px",
  color: "#e2e8f0",
  fontSize: "13px",
  padding: "8px 10px",
  fontFamily: "inherit",
};
export const label: CSSProperties = { display: "block", fontSize: "13px", fontWeight: 600, color: "#e2e8f0" };
export const check: CSSProperties = { display: "inline-flex", gap: "8px", alignItems: "center", fontSize: "12.5px", color: "#cbd5e1", cursor: "pointer" };
export const row: CSSProperties = { borderTop: "1px solid rgba(255,255,255,0.06)", padding: "10px 0" };
export const pill = (on: boolean): CSSProperties => ({
  fontSize: "12.5px",
  padding: "5px 10px",
  borderRadius: "999px",
  border: `1px solid ${on ? "rgba(78, 205, 196, 0.6)" : "rgba(255,255,255,0.14)"}`,
  background: on ? "rgba(78, 205, 196, 0.14)" : "transparent",
  color: on ? "#4ecdc4" : "#cbd5e1",
  cursor: "pointer",
});
export const badge = (color: string): CSSProperties => ({
  fontSize: "11px",
  fontWeight: 700,
  padding: "2px 8px",
  borderRadius: "999px",
  background: `${color}22`,
  color,
  whiteSpace: "nowrap",
});
