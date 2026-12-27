import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { connectorRegistry } from "@/lib/nexus/connectors/registry";
import { connectorAvailable } from "@/lib/nexus/product-profile";
import { connectorService } from "@/lib/nexus/connectors/service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const connections = await prisma.connectorConnection.findMany({
      where: { workspaceId },
      include: {
        connectorDefinition: true,
        permissions: {
          include: {
            agentDeployment: {
              include: { agentDefinition: true },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const safeConnections = connections.filter((c) => connectorAvailable(c.connectorDefinition.key)).map((c) => {
      const adapter = connectorRegistry.get(c.connectorDefinition.key);
      const tools = adapter ? adapter.listTools() : [];

      return {
        id: c.id,
        workspaceId: c.workspaceId,
        connectorKey: c.connectorDefinition.key,
        connectorName: c.connectorDefinition.name,
        category: c.connectorDefinition.category,
        authType: c.connectorDefinition.authType,
        iconKey: c.connectorDefinition.iconKey,
        displayName: c.displayName,
        accountIdentifier: c.accountIdentifier,
        status: c.status,
        lastVerifiedAt: c.lastVerifiedAt,
        lastSuccessfulAt: c.lastSuccessfulAt,
        lastErrorCode: c.lastErrorCode,
        lastErrorMessage: c.lastErrorMessage,
        scopes: c.scopes ? JSON.parse(c.scopes) : [],
        tools: tools.map((t) => ({
          key: t.key,
          name: t.name,
          description: t.description,
          actionClass: t.actionClass,
          riskLevel: t.riskLevel,
        })),
        agentPermissions: c.permissions.map((p) => ({
          agentDeploymentId: p.agentDeploymentId,
          agentName: p.agentDeployment.agentDefinition.name,
          agentKey: p.agentDeployment.agentDefinition.key,
          allowedToolKeys: p.allowedToolKeys ? JSON.parse(p.allowedToolKeys) : [],
          status: p.status,
        })),
      };
    });

    return json({ connections: safeConnections });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = await readJson<{
      connectorKey: string;
      displayName: string;
      credentials: Record<string, any>;
      config?: Record<string, any>;
    }>(request);

    if (!body.connectorKey || !body.displayName || !body.credentials) {
      return json({ error: "Missing required fields." }, 400);
    }

    const adapter = connectorRegistry.get(body.connectorKey);
    if (!adapter) {
      return json({ error: `Connector '${body.connectorKey}' not recognized.` }, 404);
    }

    if (adapter.status === "COMING_SOON") {
      return json(
        { error: `Connector '${adapter.name}' is coming soon and cannot be connected.` },
        400
      );
    }

    // 1. Live test connection before saving
    const testResult = await adapter.testConnection(body.credentials, body.config);
    if (!testResult.success) {
      return json(
        {
          error: `Connection verification failed: ${testResult.error || "Invalid credentials."}`,
          testResult,
        },
        400
      );
    }

    // 2. Save encrypted connection
    const connection = await connectorService.saveConnection({
      workspaceId,
      connectorKey: body.connectorKey,
      connectedByUserId: user.id,
      displayName: body.displayName,
      credentials: body.credentials,
      accountIdentifier: testResult.accountIdentifier,
      metadata: body.config,
    });

    return json({
      success: true,
      connectionId: connection.id,
      displayName: connection.displayName,
      accountIdentifier: connection.accountIdentifier,
      status: connection.status,
      message: testResult.message,
    });
  } catch (error) {
    return failure(error);
  }
}
