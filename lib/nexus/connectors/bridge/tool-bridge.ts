import { ZodObject } from "zod";
import { prisma } from "../../../prisma";
import { connectorRegistry } from "../registry";
import { connectorService } from "../service";
import type { NexusTool, NexusToolContext, ToolRiskLevel } from "../../../ai/tools/types";

import type { ConnectorToolDefinition } from "../core/types";
import { toolRequiresApproval } from "../approval-policy";
import { pickConnection } from "./pick-connection";
import { parseAllowedToolKeys } from "../permission-keys";

export function createConnectorNexusTool(
  connectorKey: string,
  toolDef: ConnectorToolDefinition
): NexusTool {
  return {
    key: toolDef.key,
    name: toolDef.name,
    description: toolDef.description,
    inputSchema: toolDef.inputSchema,
    riskLevel: toolDef.riskLevel as ToolRiskLevel,
    requiredPermissions:
      toolDef.actionClass === "FINANCIAL_READ" || toolDef.actionClass === "FINANCIAL_WRITE"
        ? ["FINANCIAL"]
        : toolDef.actionClass === "READ_EXTERNAL"
        ? ["READ_EXTERNAL"]
        : ["WRITE_EXTERNAL"],

    async execute(context: NexusToolContext, input: unknown) {
      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        throw new Error(`'${toolDef.key}' requires object arguments.`);
      }
      const args = input as Record<string, unknown>;
      const adapter = connectorRegistry.get(connectorKey);
      if (!adapter) {
        throw new Error(`Connector adapter '${connectorKey}' is not registered.`);
      }

      // If it's a no-auth public connector (e.g. weather, fx), execute directly.
      // These are read or link-only tools; anything needing approval must go through a connection.
      if (adapter.authType === "NO_AUTH") {
        if (toolRequiresApproval(toolDef, args)) {
          throw new Error(`'${toolDef.key}' needs approval and cannot run as a public tool.`);
        }
        const result = await adapter.executeTool(
          toolDef.key,
          {
            workspaceId: context.workspaceId,
            userId: context.userId,
            agentDeploymentId: context.agentDeploymentId,
            commandId: context.commandId,
            connectionId: "public_virtual",
            credentials: {},
          },
          args
        );

        if (!result.success) {
          throw new Error(result.error?.message || "Public connector operation failed.");
        }
        return result.data;
      }

      // For authenticated connectors, find the workspace's active connection(s)
      const rows = await prisma.connectorConnection.findMany({
        where: {
          workspaceId: context.workspaceId,
          connectorDefinition: { key: connectorKey },
          status: "CONNECTED",
        },
        select: {
          id: true,
          displayName: true,
          accountIdentifier: true,
          permissions: context.agentDeploymentId ? {
            where: { agentDeploymentId: context.agentDeploymentId },
            select: { status: true, allowedToolKeys: true },
          } : false,
        },
        orderBy: { connectedAt: "asc" },
      });
      const connections = rows.filter((row) => {
        const permission = row.permissions?.[0];
        if (!permission) return !context.agentDeploymentId || !toolDef.requiresAgentGrant;
        return permission.status === "ACTIVE" && parseAllowedToolKeys(permission.allowedToolKeys).includes(toolDef.key);
      });
      if (rows.length > 0 && connections.length === 0) {
        throw new Error(`This agent does not have access to '${toolDef.name}' on ${adapter.name}.`);
      }
      const schemaShape = toolDef.inputSchema instanceof ZodObject ? toolDef.inputSchema.shape : undefined;
      const connection = pickConnection(connections, args.account, {
        connectorName: adapter.name,
        requiresAccountChoice: Boolean(schemaShape && "account" in schemaShape),
      });

      // Execute through audited ConnectorService
      const result = await connectorService.executeTool({
        workspaceId: context.workspaceId,
        userId: context.userId,
        connectionId: connection.id,
        agentDeploymentId: context.agentDeploymentId,
        toolKey: toolDef.key,
        input: args,
        commandId: context.commandId,
      });

      if (!result.success) {
        if (result.status === "APPROVAL_REQUIRED") {
          return {
            status: "APPROVAL_REQUIRED",
            message: result.data || "Action prepared and requires human approval.",
            preparedPayload: result.preparedPayload,
          };
        }
        throw new Error(result.error?.message || "Connector tool execution failed.");
      }

      return result.data;
    },
  };
}

/**
 * Returns all connector tools as NexusTools for the ToolRegistry
 */
export function getRegisteredConnectorNexusTools(): NexusTool[] {
  const tools: NexusTool[] = [];
  for (const item of connectorRegistry.getAllTools()) {
    tools.push(createConnectorNexusTool(item.connectorKey, item.tool));
  }
  return tools;
}
