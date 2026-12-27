"use client";

import { useCallback, useEffect, useState } from "react";
import { OctagonX } from "lucide-react";
import type { FinderSettingsView } from "@/lib/nexus/product-finder/automation";
import s from "./finder.module.css";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "NEXUS could not save this.");
  return data;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => `${h === 0 ? 12 : h > 12 ? h - 12 : h}${h < 12 ? "am" : "pm"}`;

/** What runs by itself, the daily limit, and the kill switch. Owner only (the server checks). */
export default function AutomationPanel({ workspaceId }: { workspaceId: string }) {
  const url = `/api/workspaces/${workspaceId}/product-finder/settings`;
  const [v, setV] = useState<FinderSettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setV(await call<FinderSettingsView>(url));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the settings.");
    }
  }, [url]);
  useEffect(() => {
    // Loads once on open.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const save = async (patch: Partial<FinderSettingsView>) => {
    setError(null);
    try {
      setV(await call<FinderSettingsView>(url, { method: "PATCH", body: JSON.stringify(patch) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not saved.");
    }
  };
  const stop = async () => {
    setError(null);
    try {
      setV(await call<FinderSettingsView>(url, { method: "POST", body: JSON.stringify({ action: "stopAll" }) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not stopped. Try again.");
    }
  };

  if (!v) return error ? <div className={s.errorBox}>{error}</div> : null;

  return (
    <section className={s.card} aria-label="What NEXUS does by itself" style={{ marginBottom: "14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <h2 className={s.h2} style={{ marginBottom: "4px" }}>
            What NEXUS does by itself
          </h2>
          <p className={s.small} style={{ margin: 0 }}>
            You always publish on Shopee yourself, after you check the product. Orders and payments always wait for your Approve. NEXUS never pays.
          </p>
        </div>
        <button type="button" className={s.btn} style={{ background: "#b91c1c", color: "#fff" }} onClick={() => void stop()} disabled={v.stopped}>
          <OctagonX size={15} aria-hidden="true" /> {v.stopped ? "Stopped" : "Stop all automatic actions"}
        </button>
      </div>
      {error && (
        <div className={s.warnBox} role="alert" style={{ marginTop: "10px" }}>
          {error}
        </div>
      )}
      {v.stopped && (
        <div className={s.warnBox} style={{ marginTop: "10px" }}>
          Everything automatic is stopped. Switch a part back on below when you want it again.
        </div>
      )}
      <div className={s.filters} style={{ marginTop: "12px" }}>
        <label className={`${s.field} ${s.wide}`} style={{ flexDirection: "row", alignItems: "center", gap: "8px" }}>
          <input type="checkbox" checked={v.autoSendEnquiries} onChange={(e) => void save({ autoSendEnquiries: e.target.checked })} style={{ width: 18, height: 18 }} />
          <span>
            Auto-send supplier enquiries
            <span className={s.factorWeight}>
              Questions only, from your Gmail. {v.sentToday} of {v.dailyCap} sent today.
            </span>
          </span>
        </label>
        <label className={`${s.field} ${s.wide}`} style={{ flexDirection: "row", alignItems: "center", gap: "8px" }}>
          <input type="checkbox" checked={v.scheduleOn} onChange={(e) => void save({ scheduleOn: e.target.checked })} style={{ width: 18, height: 18 }} />
          <span>
            Daily run
            <span className={s.factorWeight}>Find, score, pick, Shopee file, Ravi&apos;s brief, Business Systems.</span>
          </span>
        </label>
        <label className={s.field}>
          Run at (Singapore time)
          <select className={s.input} value={v.scheduleHour} onChange={(e) => void save({ scheduleHour: Number(e.target.value) })}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
          </select>
        </label>
        <label className={s.field}>
          Picks per run
          <select className={s.input} value={v.picksPerRun} onChange={(e) => void save({ picksPerRun: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={s.small} style={{ margin: "10px 0 0" }}>
        {v.lastRunSummary ? `Last daily run${v.lastRunOn ? ` (${v.lastRunOn})` : ""}: ${v.lastRunSummary}` : "The daily run has not run yet. It runs while NEXUS is open on this PC."} Each automatic send is listed in your morning brief.
      </p>
    </section>
  );
}
