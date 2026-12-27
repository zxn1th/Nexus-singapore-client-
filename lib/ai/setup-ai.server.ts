import { connectionService, isAiNotConfigured, type ResolvedProviderRuntime } from "./connection.service";
import { friendlyError, type FriendlyError } from "./setup-guide";
import type { HelpMessage } from "./setup-help";

/**
 * The user's own connected AI for the Getting started tour, or null when there is none.
 * The built-in template engine doesn't count: the tour must show what the user's real AI does.
 */
export async function resolveTourAi(workspaceId: string, userId: string): Promise<ResolvedProviderRuntime | null> {
  try {
    const runtime = await connectionService.resolveActiveProvider(workspaceId, { userId });
    return String(runtime.providerType) === "DETERMINISTIC" ? null : runtime;
  } catch (err) {
    if (isAiNotConfigured(err)) return null;
    throw err;
  }
}

export type TourAiReply = { ok: true; text: string } | { ok: false; error: FriendlyError };

/** Sends messages to the user's AI. Failures come back as plain words; raw provider text is never returned. */
export async function askTourAi(runtime: ResolvedProviderRuntime, messages: HelpMessage[]): Promise<TourAiReply> {
  try {
    const res = await runtime.adapter.generate(
      messages,
      { model: runtime.model, temperature: 0.1, maxTokens: 700, timeoutMs: 45000 },
      runtime.config
    );
    const text = (res.text || "").trim();
    if (!text) return { ok: false, error: friendlyError("The AI returned an empty answer.", runtime.providerType) };
    return { ok: true, text };
  } catch (err) {
    console.warn("[NEXUS SETUP] AI call failed:", (err as Error)?.name || "Error");
    return { ok: false, error: friendlyError(err, runtime.providerType) };
  }
}
