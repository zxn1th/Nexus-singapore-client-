import type { Prisma } from "@prisma/client";
import { prisma } from "../../prisma";
import { requireWorkspaceAccess } from "../../workspaces/authorization";
import { gatewayRegistry } from "./registry";
import { connectionHealth, type ConnectionHealthKind } from "../connectors/connection-health";
import type { ConnectionHealthStatus } from "./types";

/** Each connection state keeps its own meaning: a rate limit is not "reconnect required". */
const HUB_HEALTH: Record<ConnectionHealthKind, { connectionStatus: "CONNECTED" | "AVAILABLE" | "NEEDS_ATTENTION"; healthStatus: ConnectionHealthStatus }> = {
  connected: { connectionStatus: "CONNECTED", healthStatus: "OPERATIONAL" },
  busy: { connectionStatus: "CONNECTED", healthStatus: "RATE_LIMITED" },
  reconnect: { connectionStatus: "NEEDS_ATTENTION", healthStatus: "RECONNECT_REQUIRED" },
  permission: { connectionStatus: "NEEDS_ATTENTION", healthStatus: "PERMISSION_REVOKED" },
  error: { connectionStatus: "NEEDS_ATTENTION", healthStatus: "UNAVAILABLE" },
  not_connected: { connectionStatus: "AVAILABLE", healthStatus: "SETUP_REQUIRED" },
};

/**
 * Integration Hub listing with each integration's connection status in one workspace.
 * Connection rows carry the account identifier (often an email), so a workspace is only
 * read after the caller's membership is checked.
 */
export async function buildIntegrationHub(userId: string, workspaceId: string | null) {
  const integrations = gatewayRegistry.list();

  let connections: Prisma.ConnectorConnectionGetPayload<{ include: { connectorDefinition: true } }>[] = [];
  if (workspaceId) {
    await requireWorkspaceAccess(userId, workspaceId);
    connections = await prisma.connectorConnection.findMany({
      where: { workspaceId },
      include: { connectorDefinition: true },
    });
  }

  // Map integrations with live status
  const hubItems = integrations.map((item) => {
    const conn = connections.find(
      (c) => c.connectorDefinition?.key === item.key || c.displayName?.toLowerCase().includes(item.name.toLowerCase())
    );

    const health = item.isPublic ? connectionHealth("CONNECTED") : connectionHealth(conn?.status, conn?.lastErrorCode);
    const { connectionStatus, healthStatus } = HUB_HEALTH[health.kind];

    return {
      key: item.key,
      name: item.name,
      category: item.category,
      connectorType: item.connectorType,
      description: item.description,
      iconKey: item.iconKey,
      supportedScopes: item.supportedScopes,
      capabilities: item.capabilities,
      usedByAgents: item.usedByAgents,
      connectionStatus,
      healthStatus,
      healthLabel: health.label,
      healthMessage: item.isPublic || health.kind === "connected" ? null : conn?.lastErrorMessage || null,
      isPublic: item.isPublic ?? false,
      accountIdentifier: conn?.accountIdentifier || null,
      lastSuccessfulAt: conn?.lastSuccessfulAt || null,
    };
  });

  return {
    integrations: hubItems,
    totalCount: hubItems.length,
    connectedCount: hubItems.filter((i) => i.connectionStatus === "CONNECTED").length,
  };
}
