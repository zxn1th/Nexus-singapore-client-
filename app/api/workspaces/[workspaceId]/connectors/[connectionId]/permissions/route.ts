import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { connectorService } from "@/lib/nexus/connectors/service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const permissions = await prisma.agentConnectorPermission.findMany({
      where: { connectorConnectionId: connectionId },
      include: {
        agentDeployment: {
          include: { agentDefinition: true },
        },
      },
    });

    return json({
      permissions: permissions.map((p) => ({
        id: p.id,
        agentDeploymentId: p.agentDeploymentId,
        agentName: p.agentDeployment.agentDefinition.name,
        agentKey: p.agentDeployment.agentDefinition.key,
        allowedToolKeys: p.allowedToolKeys ? JSON.parse(p.allowedToolKeys) : [],
        status: p.status,
      })),
    });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = await readJson<{
      agentDeploymentId: string;
      allowedToolKeys: string[];
    }>(request);

    if (!body.agentDeploymentId || !Array.isArray(body.allowedToolKeys)) {
      return json({ error: "Invalid agentDeploymentId or allowedToolKeys" }, 400);
    }

    const updated = await connectorService.setAgentPermissions({
      workspaceId,
      agentDeploymentId: body.agentDeploymentId,
      connectorConnectionId: connectionId,
      allowedToolKeys: body.allowedToolKeys,
    });

    return json({ success: true, permission: updated });
  } catch (error) {
    return failure(error);
  }
}
