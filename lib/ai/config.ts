// Server-only configuration boundary
import { getStoredSettings } from "./store";

export interface AIConfig {
  provider: "gemini" | "openai" | "deterministic" | "auto";
  model: string;
  routerModel?: string;
  agentModel?: string;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs: number;
}

export function getAiConfig(workspaceId?: string): AIConfig {
  // 1. Check user-configured dynamic settings first
  const stored = getStoredSettings(workspaceId);

  // 2. Resolve API key
  const apiKey =
    stored?.apiKey ||
    process.env.AI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.GOOGLE_API_KEY;

  // 3. Resolve Provider
  const providerPref = (stored?.provider || process.env.AI_PROVIDER || "auto").toLowerCase();

  let provider: "gemini" | "openai" | "deterministic" | "auto" = "auto";
  if (providerPref === "gemini") provider = "gemini";
  else if (providerPref === "openai" || providerPref === "openai-compatible") provider = "openai";
  else if (providerPref === "deterministic" || providerPref === "mock" || providerPref === "test") provider = "deterministic";
  else {
    // Auto-detect based on key shape & env
    if (stored?.apiKey) {
      provider = stored.apiKey.startsWith("AIzaSy") ? "gemini" : "openai";
    } else if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) {
      provider = "gemini";
    } else if (process.env.OPENAI_API_KEY) {
      provider = "openai";
    } else if (apiKey) {
      provider = apiKey.startsWith("AIzaSy") ? "gemini" : "openai";
    } else {
      // Offline fallback
      provider = "deterministic";
    }
  }

  const defaultModel =
    stored?.model ||
    process.env.AI_MODEL ||
    (provider === "gemini" ? "gemini-2.5-flash" : provider === "openai" ? "gpt-4o-mini" : "nexus-deterministic-v1");

  const baseUrl = stored?.baseUrl || process.env.AI_BASE_URL;
  const timeoutMs = stored?.timeoutMs || parseInt(process.env.AI_TIMEOUT_MS || "30000", 10);

  return {
    provider,
    model: defaultModel,
    routerModel: process.env.AI_ROUTER_MODEL || defaultModel,
    agentModel: process.env.AI_AGENT_MODEL || defaultModel,
    apiKey: apiKey?.trim(),
    baseUrl: baseUrl?.trim(),
    timeoutMs,
  };
}
