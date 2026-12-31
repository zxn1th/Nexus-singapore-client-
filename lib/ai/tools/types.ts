import { z } from "zod";
import type { NexusToolDefinition } from "../types";

export type ToolRiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ToolPermission =
  | "READ_LOCAL"
  | "WRITE_LOCAL"
  | "READ_MEMORY"
  | "WRITE_MEMORY"
  | "READ_EXTERNAL"
  | "WRITE_EXTERNAL"
  | "DESTRUCTIVE"
  | "FINANCIAL";

export function needsToolApproval(data: unknown): boolean {
  return !!data && typeof data === "object" && "status" in data && data.status === "APPROVAL_REQUIRED";
}

export interface NexusToolContext {
  userId: string;
  workspaceId: string;
  agentDeploymentId?: string;
  commandId?: string;
  conversationId?: string;
  signal?: AbortSignal;
}

export interface NexusTool<TInput = unknown, TOutput = unknown> {
  key: string;
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  riskLevel: ToolRiskLevel;
  requiredPermissions: ToolPermission[];
  execute(context: NexusToolContext, input: TInput): Promise<TOutput>;
}

/** Use the same input contract for validation and model tool declarations. */
export function zodToToolDefinition(
  key: string,
  description: string,
  schema: z.ZodType,
): NexusToolDefinition {
  const parameters = z.toJSONSchema(schema, { io: "input", target: "draft-07" });
  if (parameters.type !== "object") {
    throw new Error(`Tool "${key}" requires an object input schema.`);
  }

  delete parameters.$schema;
  return { name: key, description, parameters: { ...parameters, type: "object" } };
}
