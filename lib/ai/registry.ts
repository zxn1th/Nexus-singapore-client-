import { AIProvider } from "./types";
import { getAiConfig } from "./config";
import { GeminiProvider } from "./providers/gemini";
import { OpenAICompatibleProvider } from "./providers/openai-compatible";
import { DeterministicProvider } from "./providers/deterministic";
import { AiNotConfiguredError, deterministicFallbackAllowed } from "./fallback-policy";

// Workspace or singleton provider cache
const providerCache = new Map<string, AIProvider>();
let defaultProvider: AIProvider | null = null;

/** Stands in where no real model is configured in the shipped app: every call says "connect an AI". */
class UnconfiguredProvider implements AIProvider {
  readonly name = "unconfigured";

  async generate(): Promise<never> {
    throw new AiNotConfiguredError();
  }

  async generateStructured(): Promise<never> {
    throw new AiNotConfiguredError();
  }
}

/** The template engine in development and tests; never canned text in the shipped app. */
function fallbackProvider(): AIProvider {
  return deterministicFallbackAllowed() ? new DeterministicProvider() : new UnconfiguredProvider();
}

/**
 * Returns the configured AI Provider.
 * Server-only: verifies API key presence. Without one it falls back to the template engine in
 * development and tests only; the shipped app gets a provider that refuses with AiNotConfiguredError.
 */
export function getAIProvider(workspaceId?: string): AIProvider {
  const cacheKey = workspaceId || "__global__";
  if (providerCache.has(cacheKey)) {
    return providerCache.get(cacheKey)!;
  }

  const config = getAiConfig(workspaceId);

  let provider: AIProvider;

  if (config.provider === "gemini") {
    if (!config.apiKey) {
      console.warn("[NEXUS AI] Gemini selected but apiKey is missing. No model available.");
      return fallbackProvider();
    } else {
      provider = new GeminiProvider(config.apiKey, config.model, config.timeoutMs);
    }
  } else if (config.provider === "openai") {
    if (!config.apiKey) {
      console.warn("[NEXUS AI] OpenAI selected but apiKey is missing. No model available.");
      return fallbackProvider();
    } else {
      provider = new OpenAICompatibleProvider(
        config.apiKey,
        config.model,
        config.baseUrl,
        config.timeoutMs
      );
    }
  } else {
    // No real provider configured: template engine for tests / offline development only.
    // Not cached, so connecting a model takes effect without a reset.
    return fallbackProvider();
  }

  providerCache.set(cacheKey, provider);
  return provider;
}

/**
 * Reset cached provider instance when settings are updated
 */
export function resetAIProvider(workspaceId?: string): void {
  if (workspaceId) {
    providerCache.delete(workspaceId);
  } else {
    providerCache.clear();
  }
}

/**
 * Override provider instance for testing or specialized environments
 */
export function setAIProvider(provider: AIProvider | null): void {
  if (provider === null) {
    providerCache.clear();
  } else {
    providerCache.set("__global__", provider);
  }
}
