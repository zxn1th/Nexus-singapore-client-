/**
 * When the built-in template engine (DeterministicProvider / deterministic adapter) may stand in
 * for a real model. Kept free of other imports so the registry, the settings store and the
 * connection service can all use it without import cycles.
 */

export const AI_NOT_CONFIGURED_MESSAGE =
  "NEXUS has no AI connected yet, so it can't answer or run tasks. Open AI Setup to connect one: there are free options and it takes about 2 minutes.";

export class AiNotConfiguredError extends Error {
  readonly code = "AI_NOT_CONFIGURED";
  constructor() {
    super(AI_NOT_CONFIGURED_MESSAGE);
    this.name = "AiNotConfiguredError";
  }
}

export function isAiNotConfigured(err: unknown): boolean {
  return (err as { code?: unknown } | null | undefined)?.code === "AI_NOT_CONFIGURED";
}

/** The template engine may stand in for a real model only outside the shipped app, or when explicitly allowed. */
export function deterministicFallbackAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.NEXUS_ALLOW_DETERMINISTIC === "1";
}
