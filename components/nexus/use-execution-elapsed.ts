"use client";

import { useEffect, useState } from "react";
import type { Execution } from "@/lib/nexus/types";

export function useExecutionElapsed(execution: Execution | null, visible = true) {
  const startedAt = execution?.startedAt;
  const finished = execution?.phase === "complete" || execution?.phase === "rejected";
  const [clock, setClock] = useState<{ startedAt: string; elapsedMs: number } | null>(null);

  useEffect(() => {
    if (!startedAt || !visible) return;
    const start = Date.parse(startedAt);
    if (!Number.isFinite(start)) return;
    const update = () => setClock({ startedAt, elapsedMs: Math.max(0, Date.now() - start) });
    const timer = finished ? setTimeout(update, 0) : setInterval(update, 100);
    return () => {
      if (finished) clearTimeout(timer);
      else clearInterval(timer);
    };
  }, [startedAt, finished, visible]);

  return clock && clock.startedAt === startedAt ? clock.elapsedMs : 0;
}
