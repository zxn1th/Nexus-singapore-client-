"use client";

import { useCallback, useEffect, useState } from "react";
import type { BriefSettingsView, BriefView } from "@/lib/nexus/brief/rules";

export interface DailyBriefData {
  settings: BriefSettingsView;
  briefs: BriefView[];
  telegram: { connected: boolean; hasChat: boolean };
  /** Whether the NEXUS cloud sends the Telegram copy (needs cloud posting on). */
  cloud?: { active: boolean; error: string | null };
}

export type BriefPatch = Partial<Pick<BriefSettingsView, "enabled" | "time" | "sendTelegram" | "telegramChatId">>;

async function readReply<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const message = res.status === 403 ? "Only the workspace owner or an admin can change the daily brief." : data.error || "NEXUS couldn't do that. Try again.";
    throw new Error(message);
  }
  return data;
}

/** Loads and changes a workspace's daily brief (settings, history, Telegram readiness). */
export function useDailyBrief(workspaceId: string) {
  const base = `/api/workspaces/${workspaceId}/brief`;
  const [data, setData] = useState<DailyBriefData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      fetch(base, { cache: "no-store" })
        .then((res) => readReply<DailyBriefData>(res))
        .then((reply) => {
          setData(reply);
          setLoadError(null);
        })
        .catch((err: unknown) => setLoadError(err instanceof Error ? err.message : "Couldn't load your daily brief.")),
    [base]
  );

  useEffect(() => {
    let cancelled = false;
    fetch(base, { cache: "no-store" })
      .then((res) => readReply<DailyBriefData>(res))
      .then((reply) => !cancelled && setData(reply))
      .catch((err: unknown) => !cancelled && setLoadError(err instanceof Error ? err.message : "Couldn't load your daily brief."));
    return () => {
      cancelled = true;
    };
  }, [base]);

  const save = useCallback(
    async (patch: BriefPatch) => {
      setBusy(true);
      try {
        const reply = await readReply<DailyBriefData>(
          await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
        );
        setData(reply);
        return reply;
      } finally {
        setBusy(false);
      }
    },
    [base]
  );

  const runNow = useCallback(async () => {
    setBusy(true);
    try {
      const reply = await readReply<{ brief: BriefView }>(await fetch(`${base}/run`, { method: "POST" }));
      await load();
      return reply.brief;
    } finally {
      setBusy(false);
    }
  }, [base, load]);

  return { data, loadError, busy, load, save, runNow };
}
