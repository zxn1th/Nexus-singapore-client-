import fs from "fs";
import path from "path";
import type { AIConfig } from "./config";
import { GeminiProvider } from "./providers/gemini";
import { OpenAICompatibleProvider } from "./providers/openai-compatible";
import { DeterministicProvider } from "./providers/deterministic";
import { deterministicFallbackAllowed } from "./fallback-policy";
import { encryptSecret, decryptSecret } from "./crypto";

export interface StoredAISettings {
  provider: "auto" | "gemini" | "openai" | "deterministic";
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature?: number;
  timeoutMs?: number;
  updatedAt?: string;
  lastTestStatus?: "SUCCESS" | "FAILED" | "UNTESTED";
  lastTestLatencyMs?: number;
  lastTestMessage?: string;
}

export interface ClientAISettingsViewModel {
  provider: "auto" | "gemini" | "openai" | "deterministic";
  model: string;
  hasKey: boolean;
  maskedKey: string;
  baseUrl: string;
  temperature: number;
  timeoutMs: number;
  effectiveProvider: string;
  effectiveModel: string;
  isDeterministic: boolean;
  updatedAt?: string;
  lastTestStatus?: "SUCCESS" | "FAILED" | "UNTESTED";
  lastTestLatencyMs?: number;
  lastTestMessage?: string;
}

const SETTINGS_FILE_PATH = process.env.NEXUS_AI_SETTINGS_PATH || path.join(process.cwd(), "prisma", "nexus-ai-settings.json");

interface AllSettingsFileStructure {
  global?: StoredAISettings;
  workspaces?: Record<string, StoredAISettings>;
}

function sanitizeAndDecryptSetting(setting?: StoredAISettings): StoredAISettings | undefined {
  if (!setting) return undefined;
  const clone = { ...setting };
  if (clone.apiKey && clone.apiKey.startsWith("enc:v1:")) {
    clone.apiKey = decryptSecret(clone.apiKey) || "";
  }
  return clone;
}

function readSettingsFile(): AllSettingsFileStructure {
  try {
    if (fs.existsSync(SETTINGS_FILE_PATH)) {
      const content = fs.readFileSync(SETTINGS_FILE_PATH, "utf-8");
      const data = JSON.parse(content) as AllSettingsFileStructure;
      if (data.global) {
        data.global = sanitizeAndDecryptSetting(data.global);
      }
      if (data.workspaces) {
        for (const [wsId, wsSetting] of Object.entries(data.workspaces)) {
          data.workspaces[wsId] = sanitizeAndDecryptSetting(wsSetting)!;
        }
      }
      return data;
    }
  } catch (err) {
    console.warn("[NEXUS AI STORE] Failed to read settings file, using defaults:", err);
  }
  return {};
}

function writeSettingsFile(data: AllSettingsFileStructure): void {
  try {
    const dir = path.dirname(SETTINGS_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const toWrite: AllSettingsFileStructure = {};
    if (data.global) {
      toWrite.global = { ...data.global };
      if (toWrite.global.apiKey && !toWrite.global.apiKey.startsWith("enc:v1:")) {
        toWrite.global.apiKey = encryptSecret(toWrite.global.apiKey);
      }
    }
    if (data.workspaces) {
      toWrite.workspaces = {};
      for (const [wsId, wsSetting] of Object.entries(data.workspaces)) {
        toWrite.workspaces[wsId] = { ...wsSetting };
        if (toWrite.workspaces[wsId].apiKey && !toWrite.workspaces[wsId].apiKey?.startsWith("enc:v1:")) {
          toWrite.workspaces[wsId].apiKey = encryptSecret(toWrite.workspaces[wsId].apiKey!);
        }
      }
    }
    fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(toWrite, null, 2), "utf-8");
  } catch (err) {
    console.error("[NEXUS AI STORE] Failed to write settings file:", err);
  }
}

export function maskApiKey(key: string | undefined): string {
  if (!key || key.trim().length === 0) return "";
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••••••";
  const start = trimmed.slice(0, 6);
  const end = trimmed.slice(-4);
  return `${start}••••••••••••${end}`;
}

export function getStoredSettings(workspaceId?: string): StoredAISettings | null {
  const all = readSettingsFile();
  if (workspaceId && all.workspaces?.[workspaceId]) {
    return all.workspaces[workspaceId];
  }
  if (all.global && all.global.apiKey) {
    return all.global;
  }
  // Fall back to the first configured workspace with a valid apiKey
  if (all.workspaces) {
    for (const key of Object.keys(all.workspaces)) {
      const wsSetting = all.workspaces[key];
      if (wsSetting?.apiKey && wsSetting.apiKey.trim().length > 0) {
        return wsSetting;
      }
    }
  }
  if (all.global) {
    return all.global;
  }
  return null;
}

export function saveStoredSettings(
  workspaceId: string | undefined,
  settings: Partial<StoredAISettings>
): StoredAISettings {
  const all = readSettingsFile();
  if (!all.workspaces) all.workspaces = {};

  const existing: Partial<StoredAISettings> = (workspaceId ? all.workspaces[workspaceId] : all.global) || {};
  
  // If user provided a new key, save it. If empty string passed, clear it. If undefined, keep existing.
  let keyToSave = existing.apiKey;
  if (settings.apiKey !== undefined) {
    keyToSave = settings.apiKey.trim() || undefined;
  }

  const updated: StoredAISettings = {
    provider: settings.provider ?? existing.provider ?? "auto",
    model: settings.model ?? existing.model ?? "gemini-2.5-flash",
    apiKey: keyToSave,
    baseUrl: settings.baseUrl !== undefined ? settings.baseUrl.trim() : existing.baseUrl,
    temperature: settings.temperature ?? existing.temperature ?? 0.2,
    timeoutMs: settings.timeoutMs ?? existing.timeoutMs ?? 30000,
    updatedAt: new Date().toISOString(),
    lastTestStatus: settings.lastTestStatus ?? existing.lastTestStatus,
    lastTestLatencyMs: settings.lastTestLatencyMs ?? existing.lastTestLatencyMs,
    lastTestMessage: settings.lastTestMessage ?? existing.lastTestMessage,
  };

  if (workspaceId) {
    all.workspaces[workspaceId] = updated;
  } else {
    all.global = updated;
  }

  writeSettingsFile(all);
  return updated;
}

export function resetStoredSettings(workspaceId?: string): void {
  const all = readSettingsFile();
  if (workspaceId && all.workspaces) {
    delete all.workspaces[workspaceId];
  } else {
    delete all.global;
  }
  writeSettingsFile(all);
}

/**
 * Test connectivity against live model
 */
export async function testAIConnection(params: {
  provider: "gemini" | "openai" | "deterministic" | "auto";
  model: string;
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
}): Promise<{
  success: boolean;
  latencyMs: number;
  model: string;
  reply: string;
  error?: string;
}> {
  const start = Date.now();
  const timeout = params.timeoutMs || 25000;

  try {
    let effectiveProvider = params.provider;
    let apiKey = params.apiKey?.trim();

    if (effectiveProvider === "auto") {
      if (apiKey?.startsWith("AIzaSy")) {
        effectiveProvider = "gemini";
      } else if (apiKey) {
        effectiveProvider = "openai";
      } else if (process.env.GEMINI_API_KEY) {
        effectiveProvider = "gemini";
        apiKey = process.env.GEMINI_API_KEY;
      } else if (process.env.OPENAI_API_KEY) {
        effectiveProvider = "openai";
        apiKey = process.env.OPENAI_API_KEY;
      } else {
        // Nothing to test: a green result here would claim a working AI that does not exist.
        throw new Error("No key entered. Paste an API key, then test the connection again.");
      }
    }

    if (effectiveProvider === "deterministic") {
      if (!deterministicFallbackAllowed()) {
        throw new Error("No key entered. The built-in template engine is not an AI model; connect a provider in AI Setup.");
      }
      const provider = new DeterministicProvider();
      const res = await provider.generate([
        { role: "user", content: "NEXUS neural link verification ping. Reply with 'ACKNOWLEDGED'." }
      ]);
      return {
        success: true,
        latencyMs: Date.now() - start,
        model: res.model,
        reply: res.text,
      };
    }

    if (!apiKey) {
      throw new Error(`API key is required for live ${effectiveProvider.toUpperCase()} connection test.`);
    }

    if (effectiveProvider === "gemini") {
      const provider = new GeminiProvider(apiKey, params.model || "gemini-2.5-flash", timeout);
      const res = await provider.generate([
        { role: "user", content: "NEXUS neural link verification ping. Reply with 'ACKNOWLEDGED' and confirm your operational status." }
      ]);
      return {
        success: true,
        latencyMs: Date.now() - start,
        model: res.model,
        reply: res.text.trim(),
      };
    }

    if (effectiveProvider === "openai") {
      const provider = new OpenAICompatibleProvider(
        apiKey,
        params.model || "gpt-4o-mini",
        params.baseUrl || "https://api.openai.com/v1",
        timeout
      );
      const res = await provider.generate([
        { role: "user", content: "NEXUS neural link verification ping. Reply with 'ACKNOWLEDGED' and confirm your operational status." }
      ]);
      return {
        success: true,
        latencyMs: Date.now() - start,
        model: res.model,
        reply: res.text.trim(),
      };
    }

    throw new Error(`Unsupported provider: ${effectiveProvider}`);
  } catch (err: any) {
    return {
      success: false,
      latencyMs: Date.now() - start,
      model: params.model,
      reply: "",
      error: err.message || "Failed to establish model connection.",
    };
  }
}
