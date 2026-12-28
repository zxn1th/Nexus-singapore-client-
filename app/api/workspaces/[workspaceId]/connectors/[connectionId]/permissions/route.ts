import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { connectorService } from "@/lib/nexus/connectors/service";
import { parseAllowedToolKeys } from "@/lib/nexus/connectors/permission-keys";
import { z } from "zod";

export const runtime = "nodejs";

const permissionSchema = z.object({
  agentDeploymentId: z.string().min(1),
  allowedToolKeys: z.array(z.string().min(1)),
});

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const permissions = await prisma.agentConnectorPermission.findMany({
      where: { connectorConnectionId: connectionId, connectorConnection: { workspaceId } },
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
        allowedToolKeys: parseAllowedToolKeys(p.allowedToolKeys),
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

    const body = permissionSchema.parse(await readJson(request));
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

export async function PATCH(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const { updates } = z.object({ updates: z.array(permissionSchema).min(1) }).parse(await readJson(request));
    const permissions = await connectorService.setAgentPermissionsBatch({
      workspaceId,
      connectorConnectionId: connectionId,
      updates,
    });
    return json({ success: true, permissions });
  } catch (error) {
    return failure(error);
  }
}
