import { z } from "zod";

export type ActionClass =
  | "KNOWLEDGE_REASONING"
  | "PREPARATION"
  | "READ_EXTERNAL"
  | "WRITE_EXTERNAL"
  | "SEND_EXTERNAL"
  | "DELETE_EXTERNAL"
  | "FINANCIAL_ACTION"
  | "CONFIGURATION"
  | "NAVIGATION";

export type RoutingMode =
  | "SINGLE_AGENT"
  | "MULTI_AGENT"
  | "CLARIFICATION"
  | "DIRECT_REPLY"
  | "NAVIGATION";

export interface OperationalAgentSummary {
  deploymentId: string;
  agentKey: string;
  name: string;
  category: string;
  role: string;
  capabilities: string[];
  configuration?: Record<string, unknown>;
}

export interface NexusRouterInput {
  signal?: AbortSignal;
  userId: string;
  command: string;
  contextType: "GLOBAL" | "WORKSPACE";
  workspaceId?: string;
  workspaceName?: string;
  workspaceType?: "PERSONAL" | "BUSINESS";
  locale?: string;
  currency?: string;
  timezone?: string;
  eligibleAgents: OperationalAgentSummary[];
  recentHistory?: Array<{ role: "user" | "nexus" | "agent"; content: string }>;
}

export const RoutingPlanSchema = z.object({
  intent: z.string().describe("Concise classification of user intent"),
  mode: z
    .enum(["SINGLE_AGENT", "MULTI_AGENT", "CLARIFICATION", "DIRECT_REPLY", "NAVIGATION", "DELEGATE_WORKFORCE"])
    .transform((val) => (val === "DELEGATE_WORKFORCE" ? "SINGLE_AGENT" : val)),
  actionClass: z.enum([
    "KNOWLEDGE_REASONING",
    "PREPARATION",
    "READ_EXTERNAL",
    "WRITE_EXTERNAL",
    "SEND_EXTERNAL",
    "DELETE_EXTERNAL",
    "FINANCIAL_ACTION",
    "CONFIGURATION",
    "NAVIGATION",
  ]),
  selectedAgentDeploymentIds: z.array(z.string()).default([]),
  requiredCapabilities: z.array(z.string()).default([]),
  requiresExternalData: z.boolean().default(false),
  requiredConnectors: z.array(z.string()).default([]),
  canExecuteNow: z.boolean().default(true),
  approvalLikelyRequired: z.boolean().default(false),
  reason: z.string().describe("User-visible concise routing explanation (no hidden CoT)"),
  clarificationQuestion: z.string().optional(),
  directResponse: z.string().optional(),
  navigationRoute: z.string().optional(),
});

export type RoutingPlan = z.infer<typeof RoutingPlanSchema>;
