"use client";

import { useState } from "react";
import Link from "next/link";
import type { KpiView } from "@/lib/nexus/systems/rules";
import s from "./systems.module.css";

/**
 * One number. Four honest states: a real count (0 included), "Not connected" (with a link),
 * "Not tracked yet" (no link, no number) and "Couldn't read this right now" (with Try again).
 * The two word states use smaller muted text so they never look like data.
 */
export default function NumberTile({ kpi, workspaceId, onRetry }: { kpi: KpiView; workspaceId: string; onRetry?: () => void }) {
  const [showHint, setShowHint] = useState(false);
  const isNumber = kpi.state === "live";
  const words = kpi.state === "unavailable" ? "Couldn't load" : kpi.text || "";
  const spoken = `${kpi.label}: ${isNumber ? kpi.value : words}.${kpi.note ? ` ${kpi.note}` : ""}`;
  return (
    <div className={s.tile} role="group" aria-label={spoken}>
      {isNumber ? <div className={s.tileNum}>{kpi.value}</div> : <div className={s.tileWords}>{words}</div>}
      <div className={s.tileLabel}>{kpi.label}</div>
      {kpi.note && <div className={s.tileNote}>{kpi.estimate ? `Estimate. ${kpi.note}` : kpi.note}</div>}
      {kpi.estimate && kpi.hint && (
        <div className={s.tileNote}>
          <button type="button" className={s.link} style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => setShowHint((v) => !v)} aria-expanded={showHint}>
            See how it&apos;s worked out
          </button>
          {showHint && <div style={{ marginTop: "4px" }}>{kpi.hint}</div>}
        </div>
      )}
      {kpi.link && kpi.state === "not_connected" && (
        <div className={s.tileNote}>
          <Link className={s.link} href={`/app/w/${workspaceId}/${kpi.link.page}`}>
            {kpi.link.label} &rarr;
          </Link>
        </div>
      )}
      {kpi.state === "unavailable" && onRetry && (
        <div className={s.tileNote}>
          <button type="button" className={s.link} style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={onRetry}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
