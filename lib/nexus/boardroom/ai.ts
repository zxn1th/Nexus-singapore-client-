import type { ResolvedProviderRuntime } from "../../ai/connection.service";
import { friendlyError } from "../../ai/setup-guide";
import type { Ask } from "./council";

/** Boardroom calls on the user's own AI. A failure comes back as plain words, never raw provider text. */
export const BOARDROOM_TIMEOUT_MS = 90000;

export function askWith(runtime: ResolvedProviderRuntime): Ask {
  return async (messages, maxTokens) => {
    try {
      const res = await runtime.adapter.generate(
        messages,
        { model: runtime.model, temperature: 0.3, maxTokens, timeoutMs: BOARDROOM_TIMEOUT_MS },
        { ...runtime.config, timeoutMs: BOARDROOM_TIMEOUT_MS }
      );
      const text = (res.text || "").trim();
      if (!text) return { ok: false, error: "Your AI returned an empty answer. Try again." };
      return { ok: true, text };
    } catch (err) {
      console.warn("[NEXUS Boardroom] AI call failed:", (err as Error)?.name || "Error");
      if (err && typeof err === "object" && "status" in err && err.status === 503) {
        return { ok: false, retryable: true, error: "The AI service is temporarily unavailable (503). Try starting the council again in a few minutes." };
      }
      const f = friendlyError(err, runtime.providerType);
      if (f.kind === "unknown" || f.kind === "network") {
        return { ok: false, error: "The AI service could not finish this round. Try again or check the connection in AI Setup." };
      }
      return { ok: false, error: f.title + ". Check the connection in AI Setup." };
    }
  };
}
