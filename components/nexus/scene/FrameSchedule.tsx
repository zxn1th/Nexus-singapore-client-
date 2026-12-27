"use client";

import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { useNexus } from "@/lib/nexus/store";

export type SceneQuality = "high" | "balanced" | "performance";

// With frameloop="demand", React changes (selection, resizing, new data) can
// redraw immediately. Only motion needs a timer. Stop it entirely while idle.
export function FrameSchedule({
  quality,
  busy,
  reduced,
  onSlow,
  onUnavailable,
}: {
  quality: SceneQuality;
  busy: boolean;
  reduced: boolean;
  onSlow: () => void;
  onUnavailable: () => void;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const canvas = useThree((s) => s.gl.domElement);
  const workspace = useNexus((s) => s.workspaceId);
  const panel = useNexus((s) => s.panel);
  const covered = useNexus(
    (s) =>
      s.welcomeOpen ||
      s.createWorkspaceOpen ||
      s.paletteOpen ||
      (s.resultWindowOpen && !s.resultWindowMinimized) ||
      (s.agentWorkspaceOpen && !s.agentWorkspaceMinimized),
  );

  useEffect(() => {
    canvas.addEventListener("webglcontextlost", onUnavailable);
    return () => canvas.removeEventListener("webglcontextlost", onUnavailable);
  }, [canvas, onUnavailable]);

  useEffect(() => {
    invalidate();
    if (reduced || covered) return;
    const fps =
      quality === "performance" ? 24 : quality === "balanced" ? 36 : 60;
    const interval = 1000 / fps;
    let timer: number | undefined;
    let activeUntil = 0;
    let last = 0;
    let late = 0;
    let stopped = false;
    function tick() {
      timer = undefined;
      if (stopped || document.hidden) return;
      const now = performance.now();
      if (!busy && now >= activeUntil) return;
      // Isolated long frames, startup and tab changes should not lower quality.
      late = last && now - last > Math.max(70, interval * 2) ? late + 1 : 0;
      if (late >= 12) {
        stopped = true;
        onSlow();
        return;
      }
      last = now;
      invalidate();
      timer = window.setTimeout(tick, interval);
    }
    function wake() {
      if (document.hidden || stopped) return;
      activeUntil = performance.now() + 1700;
      if (timer === undefined) {
        last = late = 0;
        tick();
      }
    }
    function visibility() {
      window.clearTimeout(timer);
      timer = undefined;
      wake();
    }
    wake();
    document.addEventListener("visibilitychange", visibility);
    canvas.addEventListener("pointermove", wake, { passive: true });
    canvas.addEventListener("pointerdown", wake, { passive: true });
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
      canvas.removeEventListener("pointermove", wake);
      canvas.removeEventListener("pointerdown", wake);
    };
  }, [
    workspace,
    panel,
    busy,
    quality,
    reduced,
    covered,
    canvas,
    invalidate,
    onSlow,
  ]);

  return null;
}
