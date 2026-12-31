import { z } from "zod";
import type { ModelMessage } from "@/lib/ai/types";
import type { ToolExecutionEvent } from "@/lib/ai/tools/executor";
import type { Artifact } from "../types";

export type NexusBotRiskLevel = "LEVEL_0_READ" | "LEVEL_1_WRITE" | "LEVEL_1_SAFE_WRITE" | "LEVEL_2_IRREVERSIBLE";

export interface NexusBotToolContext {
  userId: string;
  workspaceId: string;
  commandId?: string;
  conversationId?: string;
  agentId: string;
}

export interface NexusBotVerificationResult {
  verified: boolean;
  score: number;
  checks: string[];
  feedback?: string;
}

export interface NexusBotAgentOutput {
  status: "COMPLETED" | "FAILED" | "REQUIRES_APPROVAL";
  summary: string;
  content: string;
  artifacts?: Artifact[];
  deliverables?: Array<{
    name: string;
    type: string;
    content: string;
  }>;
  data?: Record<string, unknown>;
  toolCalls?: Array<{
    toolKey: string;
    input: unknown;
    output: unknown;
  }>;
  verification?: NexusBotVerificationResult;
}

export interface NexusBotExecuteInput {
  usage?: import("../execution/run-usage").RunUsage;
  agentRunId?: string;
  userId: string;
  workspaceId: string;
  /** Deployed agent identity, used to resolve connector tool access and audit tool runs */
  agentDeploymentId?: string;
  agentKey?: string;
  commandId?: string;
  conversationId?: string;
  task: string;
  parameters?: Record<string, unknown>;
  context?: string;
  recentHistory?: ModelMessage[];
  authorizedTools?: string[];
  signal?: AbortSignal;
  /** Reports the full tool key list the run may call (built-ins + connector tools) */
  onToolsResolved?: (toolKeys: string[]) => void;
  /** Streams each real tool call (requested / completed / failed) to the caller */
  onToolEvent?: (event: ToolExecutionEvent) => void;
}

export interface NexusBotAgentContract {
  id: string;
  name: string;
  category:
    | "finance"
    | "research"
    | "engineering"
    | "marketing_sales"
    | "operations_legal"
    | "life_travel"
    | "creative_media"
    | "skills"
    | "gaming"
    | "teams"
    | "general"
    | "orchestration"
    | "operations"
    | "sales"
    | "marketing"
    | "creative"
    | "data"
    | "knowledge"
    | "automation"
    | "legal"
    | "education";
  description: string;
  instructions: string;
  inputSchema: z.ZodType;
  outputSchema: z.ZodType;
  capabilities: string[];
  requiredTools: string[];
  optionalTools: string[];
  riskLevel: NexusBotRiskLevel;
  timeoutMs?: number;
  execute: (input: NexusBotExecuteInput) => Promise<NexusBotAgentOutput>;
  verify?: (output: NexusBotAgentOutput) => Promise<NexusBotVerificationResult>;
}

export interface NexusBotTeamWorkflowStep {
  stepId: string;
  agentId: string;
  taskTemplate: string;
  dependsOn?: string[];
  concurrencyGroup?: string;
}

export interface NexusBotTeamContract {
  id: string;
  name: string;
  category: string;
  description: string;
  memberAgentIds: string[];
  workflow: NexusBotTeamWorkflowStep[];
  execute: (input: NexusBotExecuteInput) => Promise<NexusBotAgentOutput>;
}

export interface NexusBotChildRunState {
  id: string;
  agentId: string;
  agentName: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  inputTask: string;
  startedAt?: string;
  completedAt?: string;
  output?: NexusBotAgentOutput;
  error?: string;
}

export interface NexusBotParentRunState {
  id: string;
  userId: string;
  workspaceId: string;
  goal: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "PARTIAL_SUCCESS" | "FAILED";
  concurrencyLimit: number;
  totalSubtasks: number;
  completedSubtasks: number;
  children: NexusBotChildRunState[];
  finalSynthesizedOutput?: string;
  startedAt: string;
  completedAt?: string;
}
