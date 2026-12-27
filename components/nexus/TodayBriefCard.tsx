"use client";

import Link from "next/link";
import { Sun } from "lucide-react";
import { useDailyBrief } from "./useDailyBrief";
import { singaporeDate, type BriefSectionId, type BriefView } from "@/lib/nexus/brief/rules";

const SHORT: Partial<Record<BriefSectionId, (n: number) => string>> = {
  approvals: (n) => `${n} waiting for you`,
  posts: (n) => `${n} post${n === 1 ? "" : "s"} today`,
  calendar: (n) => `${n} on your calendar`,
  payments: (n) => `${n} payment${n === 1 ? "" : "s"}`,
  dms: (n) => `${n} new DM${n === 1 ? "" : "s"}`,
  shopping: (n) => `${n} to buy`,
  moneyChaser: (n) => `${n} customer${n === 1 ? " owes" : "s owe"} you`,
  invoices: (n) => `${n} unpaid invoice${n === 1 ? "" : "s"}`,
  safety: (n) => `${n} safety item${n === 1 ? "" : "s"} due`,
  secondBrain: (n) => `${n} new in Second Brain`,
};

function summary(brief: BriefView): string {
  const parts = brief.sections
    .filter((s) => s.state === "ok" && s.count)
    .map((s) => SHORT[s.id]?.(s.count as number))
    .filter(Boolean);
  return parts.length ? parts.slice(0, 3).join(" · ") : "Nothing needs you yet.";
}

/** A small "Today" card on the workspace home: today's brief in one line, with a link to the full page. */
export default function TodayBriefCard({ workspaceId }: { workspaceId: string }) {
  const { data } = useDailyBrief(workspaceId);
  if (!data) return null;
  const latest = data.briefs[0];
  const todays = latest && latest.date === singaporeDate() ? latest : null;
  const line = todays ? summary(todays) : data.settings.enabled ? `Your brief arrives at ${data.settings.time}.` : "Get a short brief every morning.";

  return (
    <Link
      href={`/app/w/${workspaceId}/today`}
      aria-label="Open Today"
      style={{
        pointerEvents: "auto",
        display: "flex",
        alignItems: "center",
        gap: "10px",
        marginTop: "14px",
        maxWidth: "320px",
        padding: "9px 12px",
        borderRadius: "9px",
        border: "1px solid rgba(251, 191, 36, 0.22)",
        background: "linear-gradient(120deg, rgba(59, 44, 20, 0.18), rgba(23, 21, 25, 0.55))",
        color: "#d6cdb8",
        textDecoration: "none",
      }}
    >
      <Sun size={14} color="#fbbf24" aria-hidden="true" />
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <strong style={{ fontSize: "11.5px", fontWeight: 600, color: "#e7dcc3" }}>{todays?.focus ? "Today: focus ready" : "Today"}</strong>
        <small style={{ fontSize: "10.5px", color: "#9c917b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {data.settings.enabled || todays ? line : `${line} Turn it on`}
        </small>
      </span>
    </Link>
  );
}
