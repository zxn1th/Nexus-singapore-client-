import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { prisma } from "../../../prisma";

export const workspaceInfoInputSchema = z.object({});

export type WorkspaceInfoInput = z.infer<typeof workspaceInfoInputSchema>;

export const getWorkspaceInfoTool: NexusTool<WorkspaceInfoInput> = {
  key: "get_workspace_info",
  name: "Get Current Workspace Info",
  description: "Retrieves metadata, region, currency, and configuration for the currently active workspace.",
  inputSchema: workspaceInfoInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(context: NexusToolContext) {
    if (!context.workspaceId) {
      throw new Error("No active workspace in execution context.");
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id: context.workspaceId },
      include: {
        _count: {
          select: {
            members: true,
            deployments: true,
          },
        },
      },
    });

    if (!workspace) {
      throw new Error(`Workspace not found: ${context.workspaceId}`);
    }

    return {
      id: workspace.id,
      name: workspace.name,
      slug: workspace.slug,
      type: workspace.type,
      status: workspace.status,
      region: workspace.region || "Singapore",
      currency: workspace.currency || "SGD",
      timezone: workspace.timezone || "Asia/Singapore",
      activeMembersCount: workspace._count.members,
      deployedAgentsCount: workspace._count.deployments,
      createdAt: workspace.createdAt.toISOString(),
    };
  },
};
