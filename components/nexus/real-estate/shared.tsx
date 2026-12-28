"use client";

import type { CSSProperties, ReactNode } from "react";
import { hint } from "@/components/nexus/safety/styles";

/** Shared pieces for the Real Estate Automator page. Same dark look as the rest of NEXUS. */

export const reaApi = (workspaceId: string) => `/api/workspaces/${workspaceId}/real-estate`;

export async function reaGet<T>(workspaceId: string, view: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ view, ...params }).toString();
  const res = await fetch(`${reaApi(workspaceId)}?${query}`, { signal });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not load that. Please try again.");
  return data;
}

export async function reaPost<T>(workspaceId: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(reaApi(workspaceId), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not do that. Please try again.");
  return data;
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export const ACCENT = "#4ecdc4";
export const BAND_COLOR: Record<string, string> = { HOT: "#f87171", WARM: "#fbbf24", COLD: "#60a5fa" };

export const h2: CSSProperties = { fontSize: "15px", fontWeight: 600, color: "#f8fafc", margin: "0 0 8px" };
export const row: CSSProperties = { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" };
export const primaryBtn: CSSProperties = { background: ACCENT, color: "#04111f", border: 0, borderRadius: "8px", padding: "8px 14px", fontSize: "13px", fontWeight: 600, cursor: "pointer", minHeight: "36px" };
export const ghostBtn: CSSProperties = { background: "rgba(255,255,255,0.04)", color: "#e2e8f0", border: "1px solid rgba(255,255,255,0.14)", borderRadius: "8px", padding: "7px 12px", fontSize: "13px", cursor: "pointer", minHeight: "36px" };
export const dangerBtn: CSSProperties = { ...ghostBtn, color: "#fca5a5", border: "1px solid rgba(248,113,113,0.4)" };
export const disabled = (style: CSSProperties, off: boolean): CSSProperties => (off ? { ...style, opacity: 0.5, cursor: "not-allowed" } : style);

const pill = (color: string): CSSProperties => ({ display: "inline-block", fontSize: "11px", fontWeight: 700, letterSpacing: "0.04em", color, border: `1px solid ${color}`, borderRadius: "999px", padding: "1px 8px", whiteSpace: "nowrap" });

export function Tag({ color = "#94a3b8", children }: { color?: string; children: ReactNode }) {
  return <span style={pill(color)}>{children}</span>;
}
export const DemoTag = () => <Tag color="#c4b5fd">DEMO</Tag>;
export const SimulatedTag = () => <Tag color="#c4b5fd">SIMULATED</Tag>;

export function BandTag({ band, score }: { band: string | null; score: number | null }) {
  if (!band) return <Tag>Not scored</Tag>;
  return (
    <Tag color={BAND_COLOR[band] || "#94a3b8"}>
      {score === null ? band : `${band} ${score}`}
    </Tag>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "error" }) {
  const color = tone === "error" ? "#f87171" : tone === "warn" ? "#fbbf24" : "#94a3b8";
  return (
    <p role={tone === "error" ? "alert" : undefined} style={{ ...hint, color, border: `1px solid ${color}33`, background: "rgba(2,6,23,0.4)", borderRadius: "8px", padding: "8px 10px" }}>
      {children}
    </p>
  );
}

/** Singapore date and time for a stored instant, e.g. "Sat, 12 Dec, 2:00 pm". */
export function sgShort(iso: string): string {
  return new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}
export function sgDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-SG", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${day}T00:00:00Z`));
}
