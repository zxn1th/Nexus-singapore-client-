import { z } from "zod";
import type { ToolExecutionEvent } from "@/lib/ai/tools/executor";

export const AgentResultSchema = z.object({
  status: z.enum([
    "COMPLETED",
    "NEEDS_INFORMATION",
    "REQUIRES_CONNECTOR",
    "PREPARED_ACTION",
    "CAPABILITY_MISMATCH",
    "FAILED",
  ]),
  summary: z.string().describe("Concise 1-2 sentence operational summary of the agent's work"),
  content: z.string().describe("The primary generated operational result, analysis, or prepared draft"),
  needsMoreInformation: z.boolean().default(false),
  questions: z.array(z.string()).default([]),
  requiresExternalAction: z.boolean().default(false),
  suggestedConnectors: z.array(z.string()).default([]),
  artifacts: z
    .array(
      z.object({
        name: z.string(),
        content: z.string().optional(),
        type: z.string().optional(),
        url: z.string().optional(),
        sizeBytes: z.number().optional(),
      })
    )
    .optional(),
});

export type AgentResult = z.infer<typeof AgentResultSchema>;

export interface AgentExecutionContext {
  workspaceId: string;
  workspaceName: string;
  workspaceType: "PERSONAL" | "BUSINESS";
  region: string;
  timezone: string;
  currency: string;
  locale: string;
  userRole?: string;
}

export interface AgentExecutionInput {
  usage?: import("./run-usage").RunUsage;
  deploymentId: string;
  agentKey: string;
  agentName: string;
  roleDescription: string;
  capabilities: string[];
  configuration?: Record<string, unknown>;
  workspaceContext: AgentExecutionContext;
  userCommand: string;
  recentHistory?: Array<{ role: "user" | "nexus" | "agent"; content: string }>;
  userId?: string;
  commandId?: string;
  agentRunId?: string;
  signal?: AbortSignal;
  conversationId?: string;
  /** Reports the full tool key list the run may call (built-ins + connector tools) */
  onToolsResolved?: (toolKeys: string[]) => void;
  /** Streams each real tool call (requested / completed / failed) to the caller */
  onToolEvent?: (event: ToolExecutionEvent) => void;
}

