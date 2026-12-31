import { keyLooksLike } from "./setup-guide";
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
  const stored = getStoredSettings(workspaceId);
  const envProvider = (process.env.AI_PROVIDER || "auto").toLowerCase();
  const preference = (stored?.provider || envProvider).toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const inferred = (key: string) => keyLooksLike("GEMINI", key) ? "gemini" : "openai";
  const installationProvider = envProvider === "gemini" ? "gemini"
    : ["openai", "openai-compatible"].includes(envProvider) ? "openai"
    : process.env.AI_API_KEY ? inferred(process.env.AI_API_KEY)
    : geminiKey ? "gemini" : process.env.OPENAI_API_KEY ? "openai" : "deterministic";
  const provider = ["deterministic", "mock", "test"].includes(preference) ? "deterministic"
    : preference === "gemini" ? "gemini"
    : ["openai", "openai-compatible"].includes(preference) ? "openai"
    : stored?.apiKey ? inferred(stored.apiKey) : installationProvider;

  // A server-managed key belongs only to its original provider and endpoint.
  const apiKey = stored?.apiKey || (stored?.baseUrl || provider !== installationProvider ? undefined :
    process.env.AI_API_KEY || (provider === "gemini" ? geminiKey : provider === "openai" ? process.env.OPENAI_API_KEY : undefined));

  const defaultModel =
    stored?.model ||
    process.env.AI_MODEL ||
    (provider === "gemini" ? "gemini-2.5-flash" : provider === "openai" ? "gpt-4o-mini" : "nexus-deterministic-v1");

  const baseUrl = stored?.baseUrl || (stored?.apiKey ? undefined : process.env.AI_BASE_URL);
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
