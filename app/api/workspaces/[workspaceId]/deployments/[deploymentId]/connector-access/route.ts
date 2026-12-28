import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { hasActiveAgentAccess } from "@/lib/workspaces/agent.service";
import { resolveConnectorToolAccess } from "@/lib/nexus/connectors/agent-tool-access";
import { dedupeConnectionsByAccount } from "@/lib/nexus/connectors/connection-dedupe";

export const runtime = "nodejs";

/**
 * The workspace connections this deployed agent can actually call, resolved
 * with the same role filter and permission rules the agent runtime uses.
 */
export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId, deploymentId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const deployment = await prisma.agentDeployment.findFirst({
      where: { id: deploymentId, workspaceId },
      include: { agentDefinition: true, entitlement: true },
    });
    if (!deployment) {
      return json({ error: "Agent deployment not found." }, 404);
    }

    if (deployment.status === "RETIRED" || !hasActiveAgentAccess(deployment)) {
      return json({ error: "Agent access is inactive." }, 403);
    }

    const access = await resolveConnectorToolAccess({
      workspaceId,
      agentDeploymentId: deployment.id,
      agentKey: deployment.agentDefinition.key,
    });

    const toolKeysByConnection = new Map(access.connections.map((c) => [c.connectionId, c.toolKeys]));
    const rows = toolKeysByConnection.size
      ? await prisma.connectorConnection.findMany({
          where: { workspaceId, id: { in: Array.from(toolKeysByConnection.keys()) } },
          include: { connectorDefinition: true },
          orderBy: { createdAt: "desc" },
        })
      : [];

    const connections = dedupeConnectionsByAccount(
      rows.map((c) => ({
        id: c.id,
        connectorKey: c.connectorDefinition.key,
        connectorName: c.connectorDefinition.name,
        category: c.connectorDefinition.category,
        displayName: c.displayName,
        accountIdentifier: c.accountIdentifier,
        status: c.status,
        toolKeys: toolKeysByConnection.get(c.id) || [],
      }))
    );

    return json({ agentKey: deployment.agentDefinition.key, connections });
  } catch (error) {
    return failure(error);
  }
}
