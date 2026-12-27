import { NextResponse } from "next/server";
import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { encryptSecret, decryptSecret } from "@/lib/ai/crypto";
import fs from "fs/promises";
import path from "path";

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

function getKeysFilePath(workspaceId: string) {
  return path.join(process.cwd(), "data", "workspaces", workspaceId, "agent-keys.json");
}

export async function GET(
  _request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    // Strict access: Only workspace owners and admins can view key configuration status
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    let storedKeys: Record<string, string> = {};
    try {
      const filePath = getKeysFilePath(workspaceId);
      const content = await fs.readFile(filePath, "utf-8");
      storedKeys = JSON.parse(content);
    } catch {
      storedKeys = {};
    }

    const keyStatuses = AGENT_KEY_DEFINITIONS.map((def) => {
      const envVal = process.env[def.key] || "";
      const rawStoredVal = storedKeys[def.key] || "";
      let decryptedStoredVal = "";
      if (rawStoredVal) {
        decryptedStoredVal = rawStoredVal.startsWith("enc:v1:")
          ? decryptSecret(rawStoredVal)
          : rawStoredVal;
      }
      const effectiveVal = decryptedStoredVal || envVal;
      const isConfigured = Boolean(effectiveVal);
      const masked = effectiveVal
        ? `${effectiveVal.slice(0, 4)}••••••••${effectiveVal.slice(-3)}`
        : "";

      return {
        key: def.key,
        label: def.label,
        category: def.category,
        helper: def.helper,
        isConfigured,
        maskedValue: masked,
      };
    });

    return json({ keys: keyStatuses });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = (await request.json()) as { keys?: Record<string, string> };
    const incomingKeys = body.keys || {};

    // 1. Read existing stored keys
    const filePath = getKeysFilePath(workspaceId);
    let storedKeys: Record<string, string> = {};
    try {
      const content = await fs.readFile(filePath, "utf-8");
      storedKeys = JSON.parse(content);
    } catch {
      storedKeys = {};
    }

    // 2. Encrypt and store new non-empty values (do NOT mutate process.env globally)
    for (const [key, val] of Object.entries(incomingKeys)) {
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed && !trimmed.includes("••••")) {
          storedKeys[key] = encryptSecret(trimmed);
        }
      }
    }

    // 3. Save to encrypted file
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(storedKeys, null, 2), "utf-8");

    // 4. Also propagate relevant keys to Agent Deployment configurations
    try {
      const deployments = await prisma.agentDeployment.findMany({
        where: { workspaceId },
        include: { agentDefinition: true },
      });

      for (const dep of deployments) {
        let depConfig: Record<string, any> = {};
        try {
          if (dep.configuration) depConfig = JSON.parse(dep.configuration);
        } catch {}

        let updated = false;

        // Social Media Agent
        if (dep.agentDefinition.key.includes("social")) {
          if (storedKeys["INSTAGRAM_ACCESS_TOKEN"]) {
            depConfig.instagram_token = storedKeys["INSTAGRAM_ACCESS_TOKEN"];
            updated = true;
          }
          if (storedKeys["YOUTUBE_API_KEY"]) {
            depConfig.youtube_api_key = storedKeys["YOUTUBE_API_KEY"];
            updated = true;
          }
          if (storedKeys["TWITTER_BEARER_TOKEN"]) {
            depConfig.twitter_bearer = storedKeys["TWITTER_BEARER_TOKEN"];
            updated = true;
          }
          if (storedKeys["REDDIT_CLIENT_ID"]) {
            depConfig.reddit_client_id = storedKeys["REDDIT_CLIENT_ID"];
            updated = true;
          }
        }

        // Code Agent
        if (dep.agentDefinition.key === "code" || dep.agentDefinition.key.includes("migration")) {
          if (storedKeys["GITHUB_PERSONAL_ACCESS_TOKEN"]) {
            depConfig.github_pat = storedKeys["GITHUB_PERSONAL_ACCESS_TOKEN"];
            updated = true;
          }
        }

        // Research Agents
        if (dep.agentDefinition.key.includes("research")) {
          if (storedKeys["SERPER_API_KEY"]) {
            depConfig.serper_api_key = storedKeys["SERPER_API_KEY"];
            updated = true;
          }
          if (storedKeys["TAVILY_API_KEY"]) {
            depConfig.tavily_api_key = storedKeys["TAVILY_API_KEY"];
            updated = true;
          }
        }

        // Finance Agents
        if (dep.agentDefinition.key.includes("finance") || dep.agentDefinition.key.includes("vc")) {
          if (storedKeys["FMP_API_KEY"]) {
            depConfig.fmp_api_key = storedKeys["FMP_API_KEY"];
            updated = true;
          }
        }

        if (updated) {
          await prisma.agentDeployment.update({
            where: { id: dep.id },
            data: { configuration: JSON.stringify(depConfig) },
          });
        }
      }
    } catch (err: any) {
      console.warn("[agent-keys] Deployment sync warning:", err.message);
    }

    return json({
      success: true,
      message: "Agent API keys committed and distributed to active workforce.",
    });
  } catch (error) {
    return failure(error);
  }
}
