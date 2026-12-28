import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { memoryService } from "../../memory/memory.service";
import type { MemoryType, MemoryImportance } from "@prisma/client";

export const searchMemoryInputSchema = z.object({
  query: z.string().describe("Search keywords or natural query to retrieve relevant stored memories."),
  limit: z.number().int().min(1).max(20).optional().describe("Maximum number of results to return (default 5)."),
});

export type SearchMemoryInput = z.infer<typeof searchMemoryInputSchema>;

export const searchLocalMemoryTool: NexusTool<SearchMemoryInput> = {
  key: "search_local_memory",
  name: "Search Local Memory",
  description: "Searches persistent local long-term memories and preferences isolated to this workspace and user.",
  inputSchema: searchMemoryInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_MEMORY"],

  async execute(context: NexusToolContext, input: SearchMemoryInput) {
    const results = await memoryService.searchMemory({
      userId: context.userId,
      workspaceId: context.workspaceId,
      conversationId: context.conversationId,
      agentDeploymentId: context.agentDeploymentId,
      query: input.query,
      limit: input.limit || 5,
    });

    return {
      count: results.length,
      memories: results.map((r) => ({
        id: r.record.id,
        content: r.record.content,
        summary: r.record.summary,
        type: r.record.type,
        scope: r.record.scope,
        importance: r.record.importance,
        score: r.relevanceScore,
        createdAt: r.record.createdAt.toISOString(),
      })),
    };
  },
};

export const writeMemoryInputSchema = z.object({
  content: z.string().min(3).describe("The factual knowledge, preference, decision, or context to remember."),
  type: z
    .enum(["FACT", "PREFERENCE", "DECISION", "INSTRUCTION", "BUSINESS_CONTEXT"])
    .default("BUSINESS_CONTEXT")
    .describe("Category of memory to record."),
  importance: z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]).default("NORMAL").optional(),
});

export type WriteMemoryInput = z.infer<typeof writeMemoryInputSchema>;

export const writeLocalMemoryTool: NexusTool<WriteMemoryInput> = {
  key: "write_local_memory",
  name: "Write Local Memory",
  description: "Records an important fact, decision, instruction, or preference to persistent local memory.",
  inputSchema: writeMemoryInputSchema,
  riskLevel: "MEDIUM",
  requiredPermissions: ["WRITE_MEMORY"],

  async execute(context: NexusToolContext, input: WriteMemoryInput) {
    const isPreference = input.type === "PREFERENCE";
    const scope = isPreference ? "USER" : "WORKSPACE";

    const memory = await memoryService.writeMemory({
      userId: context.userId,
      workspaceId: scope === "WORKSPACE" ? context.workspaceId : undefined,
      agentDeploymentId: context.agentDeploymentId,
      conversationId: context.conversationId,
      scope,
      type: input.type as MemoryType,
      content: input.content,
      importance: (input.importance as MemoryImportance) || "NORMAL",
      sourceType: "USER_EXPLICIT",
    });

    return {
      success: true,
      memoryId: memory.id,
      scope: memory.scope,
      type: memory.type,
      message: "Successfully stored in local persistent memory.",
    };
  },
};
