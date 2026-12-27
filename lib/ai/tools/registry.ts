import type { NexusTool, NexusToolContext } from "./types";
import { zodToToolDefinition } from "./types";
import type { NexusToolDefinition } from "../types";
import { getCurrentDatetimeTool } from "./implementations/datetime.tool";
import { calculatorTool } from "./implementations/calculator.tool";
import { getWorkspaceInfoTool } from "./implementations/workspace.tool";
import { listDeployedAgentsTool } from "./implementations/agents.tool";
import { searchLocalMemoryTool, writeLocalMemoryTool } from "./implementations/memory.tool";
import { getUserProfileSafeTool } from "./implementations/user-profile.tool";
import {
  socialMediaAnalyzeAccountTool,
  socialMediaGenerateIdeasTool,
  socialMediaDraftPostTool,
} from "./implementations/social-media.tool";
import {
  youtubeScoreHooksTool,
  youtubeValidatePackageTool,
  youtubeValidateChaptersTool,
  youtubeAnalyseTranscriptTool,
  youtubeAnalyseRetentionTool,
  youtubeRankResearchTool,
  instagramScoreHooksTool,
  instagramBuildBeatSheetTool,
  instagramValidateCaptionTool,
  instagramHumanizeTextTool,
  instagramDetectStyleFlagsTool,
  instagramAuditProfileTool,
  instagramRankResearchTool,
} from "./implementations/social-native.tool";
import {
  socialResearchSearchTrendsTool,
  socialResearchYouTubeTranscriptTool,
  socialResearchChannelStatusTool,
  socialResearchCompetitorAuditTool,
  socialResearchFetchRssTool,
} from "./implementations/social-research.tool";
import {
  secondBrainSearchTool,
  secondBrainSearchPriceListTool,
  secondBrainOpenDocumentTool,
  secondBrainRetrieveChunksTool,
  secondBrainListSourcesTool,
  secondBrainSummarizeDocumentTool,
} from "./implementations/second-brain.tool";
import {
  workspaceCreateTool,
  workspaceListFilesTool,
  workspaceReadFileTool,
  workspaceWriteFileTool,
  terminalRunTool,
  terminalGetStatusTool,
  terminalCancelTool,
  browserOpenTool,
  browserInspectTool,
  browserInteractTool,
  browserScreenshotTool,
  workspaceExportTool,
} from "./implementations/execution-lab.tool";
import { getRegisteredConnectorNexusTools } from "../../nexus/connectors/bridge/tool-bridge";
import { isExecutionLabEnabled } from "../../nexus/execution-lab/feature-gate";

export class ToolRegistry {
  private tools = new Map<string, NexusTool>();

  constructor() {
    this.register(getCurrentDatetimeTool);
    this.register(calculatorTool);
    this.register(getWorkspaceInfoTool);
    this.register(listDeployedAgentsTool);
    this.register(searchLocalMemoryTool);
    this.register(writeLocalMemoryTool);
    this.register(getUserProfileSafeTool);
    this.register(socialMediaAnalyzeAccountTool);
    this.register(socialMediaGenerateIdeasTool);
    this.register(socialMediaDraftPostTool);

    // Agent-Reach Research Capability Layer
    this.register(socialResearchSearchTrendsTool);
    this.register(socialResearchYouTubeTranscriptTool);
    this.register(socialResearchChannelStatusTool);
    this.register(socialResearchCompetitorAuditTool);
    this.register(socialResearchFetchRssTool);

    // Native YouTube Tools
    this.register(youtubeScoreHooksTool);
    this.register(youtubeValidatePackageTool);
    this.register(youtubeValidateChaptersTool);
    this.register(youtubeAnalyseTranscriptTool);
    this.register(youtubeAnalyseRetentionTool);
    this.register(youtubeRankResearchTool);

    // Native Instagram Tools
    this.register(instagramScoreHooksTool);
    this.register(instagramBuildBeatSheetTool);
    this.register(instagramValidateCaptionTool);
    this.register(instagramHumanizeTextTool);
    this.register(instagramDetectStyleFlagsTool);
    this.register(instagramAuditProfileTool);
    this.register(instagramRankResearchTool);

    // Second Brain Authorized Tools
    this.register(secondBrainSearchTool);
    this.register(secondBrainSearchPriceListTool);
    this.register(secondBrainOpenDocumentTool);
    this.register(secondBrainRetrieveChunksTool);
    this.register(secondBrainListSourcesTool);
    this.register(secondBrainSummarizeDocumentTool);

    // Execution Lab Sandbox & Browser Tools — GATED behind feature flag
    // These tools run child_process.spawn() on the bare host with no container isolation.
    // Disabled by default; set EXECUTION_LAB_ENABLED=true ONLY with proper sandboxing.
    if (isExecutionLabEnabled()) {
      this.register(workspaceCreateTool);
      this.register(workspaceListFilesTool);
      this.register(workspaceReadFileTool);
      this.register(workspaceWriteFileTool);
      this.register(terminalRunTool);
      this.register(terminalGetStatusTool);
      this.register(terminalCancelTool);
      this.register(browserOpenTool);
      this.register(browserInspectTool);
      this.register(browserInteractTool);
      this.register(browserScreenshotTool);
      this.register(workspaceExportTool);
    }

    // Register Phase 05 Connector Tools
    for (const cTool of getRegisteredConnectorNexusTools()) {
      this.register(cTool);
    }
  }

  register(tool: NexusTool): void {
    this.tools.set(tool.key, tool);
  }

  get(key: string): NexusTool | undefined {
    return this.tools.get(key);
  }

  has(key: string): boolean {
    return this.tools.has(key);
  }

  listAll(): NexusTool[] {
    return Array.from(this.tools.values());
  }

  /**
   * Filter tools available to a specific execution context and agent permission set
   */
  listAvailable(_context: NexusToolContext, allowedKeys?: string[]): NexusTool[] {
    if (allowedKeys && allowedKeys.length > 0) {
      return allowedKeys
        .map((k) => this.tools.get(k))
        .filter((t): t is NexusTool => Boolean(t));
    }
    return this.listAll();
  }

  /**
   * Produce normalized NexusToolDefinition schemas for passing to LLM provider adapters
   */
  getDefinitions(keys?: string[]): NexusToolDefinition[] {
    const list = keys && keys.length > 0
      ? keys
          .map(
            (k) =>
              this.tools.get(k) ||
              this.tools.get(k.replace(/_/g, ".")) ||
              Array.from(this.tools.values()).find((t) => t.key.replace(/[^a-zA-Z0-9_-]/g, "_") === k)
          )
          .filter((t): t is NexusTool => Boolean(t))
      : this.listAll();

    return list.map((t) => {
      // NVIDIA / OpenAI / Anthropic strict tool naming standard: only a-z, A-Z, 0-9, underscores, dashes
      const sanitizedName = t.key.replace(/[^a-zA-Z0-9_-]/g, "_");
      return zodToToolDefinition(sanitizedName, t.description, t.inputSchema as any);
    });
  }
}

export const toolRegistry = new ToolRegistry();
