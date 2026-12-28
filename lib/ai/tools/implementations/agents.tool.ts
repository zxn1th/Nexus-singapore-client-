import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { prisma } from "../../../prisma";

export const listAgentsInputSchema = z.object({
  status: z
    .enum(["ACTIVE", "PAUSED", "ALL"])
    .optional()
    .describe("Filter by deployment status. Defaults to ACTIVE."),
});

export type ListAgentsInput = z.infer<typeof listAgentsInputSchema>;

export const listDeployedAgentsTool: NexusTool<ListAgentsInput> = {
  key: "list_deployed_agents",
  name: "List Deployed Agents",
  description: "Lists active and deployed AI agents currently operational in this workspace.",
  inputSchema: listAgentsInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(context: NexusToolContext, input: ListAgentsInput) {
    if (!context.workspaceId) {
      throw new Error("No active workspace in execution context.");
    }

    const statusFilter = input.status === "ALL" ? undefined : input.status === "PAUSED" ? "PAUSED" : "DEPLOYED";

    const deployments = await prisma.agentDeployment.findMany({
      where: {
        workspaceId: context.workspaceId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: {
        agentDefinition: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return {
      workspaceId: context.workspaceId,
      totalDeployed: deployments.length,
      agents: deployments.map((d) => ({
        deploymentId: d.id,
        agentDefinitionId: d.agentDefinitionId,
        name: d.agentDefinition.name,
        category: d.agentDefinition.category,
        description: d.agentDefinition.shortDescription,
        status: d.status,
        deployedAt: d.deployedAt.toISOString(),
      })),
    };
  },
};
