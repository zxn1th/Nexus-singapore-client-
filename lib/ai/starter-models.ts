/**
 * Good first models for someone who has just made a key, best first (checked against each
 * provider's live model list on 4 Nov 2026). Providers retire models often, so the setup
 * wizard picks from the key's live model list and only uses these as preferences.
 */
export const STARTER_MODELS: Record<string, string[]> = {
  GEMINI: ["gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
  OPENROUTER: ["google/gemma-4-31b-it:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "nvidia/nemotron-3.5-super-vl:free"],
  NVIDIA: ["nvidia/nemotron-3-super-120b-a12b", "moonshotai/kimi-k2.6", "deepseek-ai/deepseek-v4.1-flash"],
  ANTHROPIC: ["claude-haiku-5-5", "claude-sonnet-5-5"],
};

/** Only text models returned by discovery. Avoid image, voice and specialist endpoints. */
export function guidedGeminiModels(available: Array<{ id: string }>): string[] {
  const ids = new Set(available.map(m => m.id).filter(id =>
    /^gemini-(?:\d+(?:\.\d+)?-)?(?:flash(?:-lite)?|pro)(?:-latest|-preview)?$/.test(id)
  ));
  const preferred = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.6-flash"];
  return [...new Set([...preferred.filter(id => ids.has(id)), ...ids])];
}

export const GEMINI_DEFAULT_MODEL = STARTER_MODELS.GEMINI[0];
export const NVIDIA_DEFAULT_MODEL = STARTER_MODELS.NVIDIA[0];

/**
 * Chooses the model a new connection starts on: a preferred model the key can use, else
 * (for OpenRouter only free ones, so a free key never runs up a bill) the first that supports tools.
 */
export function pickStarterModel(
  providerType: string,
  available: Array<{ id: string; supportsTools?: boolean }>
): string | null {
  const type = providerType.toUpperCase();
  const usable = type === "OPENROUTER" ? available.filter((m) => m.id.endsWith(":free")) : available;
  if (usable.length === 0) return null;
  const ids = new Set(usable.map((m) => m.id));
  const preferred = (STARTER_MODELS[type] || []).find((id) => ids.has(id));
  if (preferred) return preferred;
  return (usable.find((m) => m.supportsTools !== false) || usable[0]).id;
}
