import { keyLooksLike } from "./setup-guide";
import fs from "fs";
import path from "path";
import { GeminiProvider } from "./providers/gemini";
import { OpenAICompatibleProvider } from "./providers/openai-compatible";
import { DeterministicProvider } from "./providers/deterministic";
import { deterministicFallbackAllowed } from "./fallback-policy";
import { randomUUID } from "node:crypto";
import { dataRoot } from "@/lib/storage/data-root";
import { encryptSecret, decryptSecretStrict } from "./crypto";
import { errorMessage } from "@/lib/error-message";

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

const SETTINGS_FILE_PATH = process.env.NEXUS_AI_SETTINGS_PATH ||
  path.join(process.env.NEXUS_DATA_DIR ? dataRoot() : path.join(process.cwd(), "prisma"), "nexus-ai-settings.json");

interface AllSettingsFileStructure {
  global?: StoredAISettings;
  workspaces?: Record<string, StoredAISettings>;
}

// Read and update one record at a time. Never turn an unreadable file into
// an empty store, or overwrite another workspace's ciphertext during a save.
function readSettingsFile(): AllSettingsFileStructure {
  const info = fs.lstatSync(SETTINGS_FILE_PATH, { throwIfNoEntry: false });
  if (!info) return {};
  try {
    if (!info.isFile() || info.nlink !== 1) throw Error();
    const data: AllSettingsFileStructure = JSON.parse(fs.readFileSync(SETTINGS_FILE_PATH, "utf8"));
    const record = (v: unknown) => v && typeof v === "object" && !Array.isArray(v);
    if (!record(data) || (data.workspaces !== undefined && !record(data.workspaces))) throw Error();
    for (const entry of [data.global, ...Object.values(data.workspaces ?? {})]) {
      if (entry !== undefined && (!record(entry) || (entry.apiKey != null && typeof entry.apiKey !== "string"))) throw Error();
    }
    return data;
  } catch {
    throw new Error("Cannot read AI settings. Check storage or restore a verified backup.");
  }
}

function openSetting(setting?: StoredAISettings): StoredAISettings | null {
  if (!setting) return null;
  if (!setting.apiKey?.startsWith("enc:v1:")) return { ...setting };
  const apiKey = decryptSecretStrict(setting.apiKey);
  if (!apiKey) throw new Error("Cannot open the stored AI key. Check the installation's encryption key.");
  return { ...setting, apiKey };
}

function writeSettingsFile(data: AllSettingsFileStructure): void {
  for (const entry of [data.global, ...Object.values(data.workspaces ?? {})]) {
    if (entry?.apiKey && !entry.apiKey.startsWith("enc:v1:")) entry.apiKey = encryptSecret(entry.apiKey);
  }
  fs.mkdirSync(path.dirname(SETTINGS_FILE_PATH), { recursive: true, mode: 0o700 });
  const tmp = SETTINGS_FILE_PATH + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600, flag: "wx", flush: true });
    fs.renameSync(tmp, SETTINGS_FILE_PATH);
  } catch {
    fs.rmSync(tmp, { force: true });
    throw new Error("Could not save AI settings. Check storage permissions and available space.");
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
  if (workspaceId) {
    return all.workspaces && Object.hasOwn(all.workspaces, workspaceId)
      ? openSetting(all.workspaces[workspaceId])
      : null;
  }
  return openSetting(all.global);
}

export function saveStoredSettings(
  workspaceId: string | undefined,
  settings: Partial<StoredAISettings>
): StoredAISettings {
  const all = readSettingsFile();
  const workspaces: Record<string, StoredAISettings> = Object.assign(Object.create(null), all.workspaces);
  all.workspaces = workspaces;
  const existing: Partial<StoredAISettings> = openSetting(workspaceId ? workspaces[workspaceId] : all.global) ?? {};

  // If user provided a new key, save it. If empty string passed, clear it. If undefined, keep existing.
  let keyToSave = existing.apiKey;
  if (settings.apiKey !== undefined) {
    keyToSave = settings.apiKey.trim() || undefined;
    if (keyToSave?.startsWith("enc:v1:")) throw new Error("Enter the original provider key.");
  }

  const provider = settings.provider ?? existing.provider ?? "auto";
  const baseUrl = settings.baseUrl?.trim() ?? existing.baseUrl;
  if (existing.apiKey && settings.apiKey === undefined &&
      (provider !== existing.provider || (baseUrl || "") !== (existing.baseUrl || ""))) {
    throw Object.assign(new Error("Enter a new key or clear the old key when changing AI endpoints."), { statusCode: 400 });
  }
  const updated: StoredAISettings = {
    provider,
    model: settings.model ?? existing.model ?? "gemini-2.5-flash",
    apiKey: keyToSave,
    baseUrl,
    temperature: settings.temperature ?? existing.temperature ?? 0.2,
    timeoutMs: settings.timeoutMs ?? existing.timeoutMs ?? 30000,
    updatedAt: new Date().toISOString(),
    lastTestStatus: settings.lastTestStatus ?? existing.lastTestStatus,
    lastTestLatencyMs: settings.lastTestLatencyMs ?? existing.lastTestLatencyMs,
    lastTestMessage: settings.lastTestMessage ?? existing.lastTestMessage,
  };

  if (workspaceId) {
    workspaces[workspaceId] = { ...updated };
  } else {
    all.global = { ...updated };
  }

  writeSettingsFile(all);
  return updated;
}

export function resetStoredSettings(workspaceId?: string): void {
  const all = readSettingsFile();
  if (workspaceId) {
    if (!all.workspaces || !Object.hasOwn(all.workspaces, workspaceId)) return;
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
      if (keyLooksLike("GEMINI", apiKey)) {
        effectiveProvider = "gemini";
      } else if (apiKey) {
        effectiveProvider = "openai";
      } else if (!params.baseUrl && process.env.GEMINI_API_KEY) {
        effectiveProvider = "gemini";
        apiKey = process.env.GEMINI_API_KEY;
      } else if (!params.baseUrl && process.env.OPENAI_API_KEY) {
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
      if (!res.text?.trim()) throw new Error("No response from the selected model.");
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
      if (!res.text?.trim()) throw new Error("No response from the selected model.");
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
      if (!res.text?.trim()) throw new Error("No response from the selected model.");
      return {
        success: true,
        latencyMs: Date.now() - start,
        model: res.model,
        reply: res.text.trim(),
      };
    }

    throw new Error(`Unsupported provider: ${effectiveProvider}`);
  } catch (err) {
    return {
      success: false,
      latencyMs: Date.now() - start,
      model: params.model,
      reply: "",
      error: errorMessage(err, "Failed to establish model connection."),
    };
  }
}
