"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useNexus } from "@/lib/nexus/store";

const SpatialCanvas = lazy(() => import("./SpatialCanvas"));
const motionQuery = "(prefers-reduced-motion: reduce)";

function observeMotion(notify: () => void) {
  const preference = window.matchMedia(motionQuery);
  preference.addEventListener("change", notify);
  return () => preference.removeEventListener("change", notify);
}

// Probe only when the user opts into the spatial view. Never send or persist
// device information. Some browsers report software WebGL as fully supported.
function graphicsSupport() {
  let context: WebGL2RenderingContext | null = null;
  try {
    context = document.createElement("canvas").getContext("webgl2", {
      failIfMajorPerformanceCaveat: true,
      antialias: false,
      powerPreference: "low-power",
    });
    if (!context) return "unavailable";
    const info = context.getExtension("WEBGL_debug_renderer_info");
    const driver = context.getParameter(
      info?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER,
    );
    if (
      /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|lavapipe/i.test(
        driver,
      )
    )
      return "unavailable";
    const memory = (navigator as Navigator & { deviceMemory?: number })
      .deviceMemory;
    return navigator.hardwareConcurrency <= 4 ||
      (memory !== undefined && memory <= 4)
      ? "limited"
      : "available";
  } catch {
    return "unavailable";
  } finally {
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

const loading = (
  <div className="scene-loading" role="status">
    Loading spatial view…
  </div>
);

export default function NeuralWorld({
  onUnavailable,
}: {
  onUnavailable?: () => void;
}) {
  const [support, setSupport] = useState<ReturnType<typeof graphicsSupport>>();
  const [slow, setSlow] = useState(false);
  const unavailable = useCallback(() => setSupport("unavailable"), []);
  const decrease = useCallback(() => setSlow(true), []);
  const quality = useNexus((s) => s.quality);
  const reduceMotion = useNexus((s) => s.reducedMotion);
  const systemReduce = useSyncExternalStore(
    observeMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
  const reduced = reduceMotion || systemReduce;
  const constrained =
    reduced || slow || support === "limited" || quality === "performance";
  useEffect(() => {
    const id = requestAnimationFrame(() => setSupport(graphicsSupport()));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (support === "unavailable") onUnavailable?.();
  }, [support, onUnavailable]);
  if (!support) return loading;
  if (support === "unavailable") {
    if (!onUnavailable) throw new Error("Spatial view unavailable.");
    return (
      <div className="scene-loading" role="status">
        Opening the workspace list…
      </div>
    );
  }
  return (
    <Suspense fallback={loading}>
      <SpatialCanvas
        quality={constrained ? "performance" : quality}
        reduced={reduced}
        onSlow={constrained ? unavailable : decrease}
        onUnavailable={unavailable}
      />
    </Suspense>
  );
}
