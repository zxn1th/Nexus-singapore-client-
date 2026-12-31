import { dataRoot } from "@/lib/storage/data-root";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { encryptSecret, decryptSecretStrict } from "@/lib/ai/crypto";

export const runtime = "nodejs";

const AGENT_KEY_DEFINITIONS = [
  // Social Media
  { key: "INSTAGRAM_ACCESS_TOKEN", label: "Instagram Access Token / Cookie", category: "Social Media", helper: "Instagram Graph API token or session cookie for Reels & hashtag analytics" },
  { key: "YOUTUBE_API_KEY", label: "YouTube Data API Key", category: "Social Media", helper: "Extracts video metadata, transcripts, and view velocity metrics" },
  { key: "TWITTER_BEARER_TOKEN", label: "Twitter / X Bearer Token", category: "Social Media", helper: "X API v2 token for tweet scraping and viral thread analytics" },
  { key: "REDDIT_CLIENT_ID", label: "Reddit Client ID", category: "Social Media", helper: "Reddit application ID for subreddit trend discovery" },
  { key: "REDDIT_CLIENT_SECRET", label: "Reddit Client Secret", category: "Social Media", helper: "Reddit client secret for authorized API access" },
  { key: "LINKEDIN_ACCESS_TOKEN", label: "LinkedIn Access Token", category: "Social Media", helper: "Enables company page publishing drafts and analytics" },

  // Search & Research
  { key: "SERPER_API_KEY", label: "Serper / Google Search API Key", category: "Research & Web", helper: "Real-time Google search scraping for research agents" },
  { key: "TAVILY_API_KEY", label: "Tavily AI Search Key", category: "Research & Web", helper: "Autonomous deep research and web citation engine" },

  // Financial & VC
  { key: "FMP_API_KEY", label: "FinancialModelingPrep API Key", category: "Financial & VC", helper: "SEC 10-K filings, earnings transcripts, and financial ratios" },
  { key: "ALPHAVANTAGE_API_KEY", label: "AlphaVantage Market Data Key", category: "Financial & VC", helper: "Equities, FX rates, and economic indicators" },

  // Engineering & Code
  { key: "GITHUB_PERSONAL_ACCESS_TOKEN", label: "GitHub Personal Access Token", category: "Engineering", helper: "Repository inspection, PR diff reviews, and issue triage" },
  { key: "HUGGINGFACE_API_TOKEN", label: "Hugging Face Access Token", category: "Engineering", helper: "Model downloads and inference endpoints" },
];

const keyNames = new Set(AGENT_KEY_DEFINITIONS.map(({ key }) => key));
const input = z.object({
  keys: z.record(z.string().refine(key => keyNames.has(key), "Unknown API key."), z.string().trim().max(8192)),
}).strict();

type WorkspaceRoute = { params: Promise<{ workspaceId: string }> };

function keysFile(workspaceId: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(workspaceId)) throw new Error("Invalid workspace identifier.");
  return path.join(dataRoot(), "workspaces", workspaceId, "agent-keys.json");
}

async function readStored(file: string): Promise<Record<string, string>> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  // Never silently discard unreadable entries on the next save.
  const result = z.record(z.string(), z.string()).safeParse(JSON.parse(text));
  if (!result.success) throw new Error("The workspace API key store could not be read.");
  const entries = Object.entries(result.data).map(([key, value]) => {
    const secret = value.startsWith("enc:v1:") ? decryptSecretStrict(value) : value;
    if (secret === null) throw new Error("The workspace API key store could not be opened.");
    return [key, secret];
  });
  return Object.fromEntries(entries);
}

// One writer per workspace in the single-server SQLite deployment. Atomic replacement
// also lets a simultaneous status request see either complete version of the file.
const pendingWrites = new Map<string, Promise<void>>();

async function saveKeys(file: string, changes: Record<string, string>) {
  const previous = pendingWrites.get(file) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const merged = { ...await readStored(file), ...changes };
    const encrypted = Object.fromEntries(Object.entries(merged).map(([key, value]) => [key, encryptSecret(value)]));
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = file + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(temporary, JSON.stringify(encrypted), { mode: 0o600, flag: "wx", flush: true });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  });
  pendingWrites.set(file, next);
  try {
    await next;
  } finally {
    if (pendingWrites.get(file) === next) pendingWrites.delete(file);
  }
}

export async function GET(_request: Request, props: WorkspaceRoute) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const stored = await readStored(keysFile(workspaceId));
    // Installation-wide environment values belong to the operator, not to any one workspace.
    return json({
      keys: AGENT_KEY_DEFINITIONS.map(def => {
        const value = stored[def.key];
        return {
          ...def,
          isConfigured: Boolean(value),
          maskedValue: value ? "••••" + (value.length > 10 ? value.slice(-3) : "") : "",
        };
      }),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, props: WorkspaceRoute) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const { workspace } = await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    if (workspace.status !== "ACTIVE") return json({ error: "Restore this workspace before saving keys." }, 409);
    const { keys } = input.parse(await readJson(request));
    const changes = Object.fromEntries(Object.entries(keys).filter(([, value]) => value && !value.includes("••••")));
    if (!Object.keys(changes).length) return json({ error: "Enter an API key to save." }, 400);
    // Keep secrets out of deployment configuration, which is used by the model and client.
    await saveKeys(keysFile(workspaceId), changes);
    return json({ success: true, message: "Workspace API keys saved." });
  } catch (error) {
    return failure(error);
  }
}
