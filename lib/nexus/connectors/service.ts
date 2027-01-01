import { prisma } from "../../prisma";
import { connectorRegistry } from "./registry";
import { encryptSecret, decryptSecret } from "../../ai/crypto";

import {
  ConnectorExecutionContext,
  ConnectorToolDefinition,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "./core/types";
import { stripInternalKeys, toolNeedsAgentGrant, toolRequiresApproval } from "./approval-policy";
import { isPhoneOrigin, phoneBlocksTool, phoneNeedsApproval, PHONE_REFUSAL } from "../app-chat/phone-rules";
import { isUnconfirmedAction, pendingActions } from "./pending-actions";
import { classifyProviderError, plainConnectionMessage, RATE_LIMITED_CODE } from "./connection-health";
import { parseAllowedToolKeys } from "./permission-keys";

/** Outcome of the pre-call token check: "failed" means the call must not run. */
export type CredentialRefreshOutcome = "valid" | "refreshed" | "failed";

interface PermittedConnectorTool {
  connectionId: string;
  connectorKey: string;
  displayName: string;
  toolKey: string;
  tool: ConnectorToolDefinition;
}

interface ExecutionAudit {
  startTime: number;
  input: Record<string, unknown>;
  /** PendingAction this row belongs to: the one that was approved, or the one a queued call created. */
  approvedActionId?: string;
  approvedByUserId?: string;
  /** Shared by every row of one command: the NexusCommand id, else the PendingAction id. */
  correlationId?: string;
}

function failed(code: string, message: string): ConnectorToolResult {
  return { success: false, status: "FAILED", error: { code, message }, fetchedAt: new Date().toISOString(), isLive: true };
}

export class ConnectorService {
  /**
   * Save or update an external connection with encrypted credentials
   */
  async saveConnection(params: {
    workspaceId: string;
    connectorKey: string;
    connectedByUserId: string;
    displayName: string;
    credentials: Record<string, unknown>;
    accountIdentifier?: string;
    scopes?: string[];
    metadata?: Record<string, unknown>;
    expiresAt?: Date;
  }) {
    const definition = await prisma.connectorDefinition.findUnique({
      where: { key: params.connectorKey },
    });
    if (!definition) {
      throw new Error(`Connector definition '${params.connectorKey}' not found.`);
    }

    // Reconnecting the same account updates its existing row instead of adding
    // a duplicate. Without an account identifier there is nothing to match on.
    const accountIdentifier = params.accountIdentifier?.trim() || undefined;
    const existing = accountIdentifier
      ? await prisma.connectorConnection.findFirst({
          where: {
            workspaceId: params.workspaceId,
            connectorDefinitionId: definition.id,
            accountIdentifier,
          },
          orderBy: { createdAt: "desc" },
        })
      : null;

    // Providers such as Google only return a refresh token on first consent, so
    // a reconnect keeps the stored one when the new grant has none.
    let credentials = params.credentials;
    let encryptedRefreshData: string | undefined;
    if (typeof credentials.refreshToken === "string" && credentials.refreshToken) {
      encryptedRefreshData = encryptSecret(credentials.refreshToken);
    } else if (existing?.encryptedRefreshData) {
      encryptedRefreshData = existing.encryptedRefreshData;
      try {
        const previousRefreshToken = decryptSecret(existing.encryptedRefreshData);
        if (previousRefreshToken) {
          credentials = { ...credentials, refreshToken: previousRefreshToken };
        }
      } catch {
        // Unreadable old token: keep the new grant as-is.
      }
    }

    // Encrypt sensitive credentials
    const encryptedCredentialData = encryptSecret(JSON.stringify(credentials));

    if (existing) {
      return prisma.connectorConnection.update({
        where: { id: existing.id },
        data: {
          connectedByUserId: params.connectedByUserId,
          displayName: params.displayName,
          encryptedCredentialData,
          encryptedRefreshData: encryptedRefreshData ?? null,
          scopes: JSON.stringify(params.scopes || []),
          metadata: params.metadata ? JSON.stringify(params.metadata) : existing.metadata,
          status: "CONNECTED",
          lastVerifiedAt: new Date(),
          lastErrorCode: null,
          lastErrorMessage: null,
          expiresAt: params.expiresAt ?? null,
        },
        include: { connectorDefinition: true },
      });
    }

    const connection = await prisma.connectorConnection.create({
      data: {
        workspaceId: params.workspaceId,
        connectorDefinitionId: definition.id,
        connectedByUserId: params.connectedByUserId,
        displayName: params.displayName,
        accountIdentifier,
        encryptedCredentialData,
        encryptedRefreshData,
        scopes: JSON.stringify(params.scopes || []),
        metadata: params.metadata ? JSON.stringify(params.metadata) : null,
        status: "CONNECTED",
        lastVerifiedAt: new Date(),
        expiresAt: params.expiresAt,
      },
      include: { connectorDefinition: true },
    });

    return connection;
  }

  /**
   * Decrypt credentials in memory for a connection
   */
  async getDecryptedCredentials(connectionId: string): Promise<Record<string, unknown>> {
    const conn = await prisma.connectorConnection.findUnique({
      where: { id: connectionId },
    });
    if (!conn) throw new Error("Connection not found.");

    const raw = decryptSecret(conn.encryptedCredentialData);
    if (!raw) throw new Error("Failed to decrypt connector credentials.");

    try {
      const credentials: unknown = JSON.parse(raw);
      if (typeof credentials !== "object" || credentials === null || Array.isArray(credentials)) {
        throw new Error("Connector credentials must be a JSON object.");
      }
      return credentials as Record<string, unknown>;
    } catch {
      throw new Error("Corrupted credential payload.");
    }
  }

  /**
   * Real connection test and verification
   */
  async testConnection(
    connectionId: string,
    workspaceId: string
  ): Promise<ConnectorConnectionTestResult> {
    const conn = await prisma.connectorConnection.findFirst({
      where: { id: connectionId, workspaceId },
      include: { connectorDefinition: true },
    });
    if (!conn) throw new Error("Connection not found in workspace.");
    if (conn.status === "DISCONNECTED") throw new Error("This connection has been disconnected.");

    const adapter = connectorRegistry.get(conn.connectorDefinition.key);
    if (!adapter) throw new Error(`Adapter for ${conn.connectorDefinition.key} not found.`);

    // OAuth access tokens (Google, Microsoft, Xero) last about an hour. Refresh first, exactly as a
    // real tool call does, so "Test" never reports (and records) a healthy connection as broken.
    if ((await this.refreshCredentialsIfNeeded(connectionId)) === "failed") {
      return {
        success: false,
        status: "REAUTH_REQUIRED",
        latencyMs: 0,
        error: plainConnectionMessage(conn.connectorDefinition.name, "REAUTH_REQUIRED"),
      };
    }

    const creds = await this.getDecryptedCredentials(connectionId);
    let config: Record<string, unknown> = {};
    if (conn.metadata) {
      try {
        config = JSON.parse(conn.metadata);
      } catch {}
    }

    const result = await adapter.testConnection(creds, config);
    const plainOutcome =
      result.status === "EXPIRED" || result.status === "REAUTH_REQUIRED"
        ? "REAUTH_REQUIRED"
        : result.status === "PERMISSION_REVOKED" || result.status === "RATE_LIMITED"
        ? result.status
        : "ERROR";

    // Update connection status in DB
    await prisma.connectorConnection.updateMany({
      where: { id: connectionId, status: { not: "DISCONNECTED" } },
      data: {
        status: result.status,
        lastVerifiedAt: new Date(),
        lastSuccessfulAt: result.success ? new Date() : undefined,
        lastErrorCode: result.error ? result.status : null,
        lastErrorMessage: result.success ? null : plainConnectionMessage(conn.connectorDefinition.name, plainOutcome),
        accountIdentifier: result.accountIdentifier || conn.accountIdentifier,
      },
    });

    return result;
  }

  /**
   * Disconnect and wipe credentials
   */
  async disconnect(connectionId: string, workspaceId: string): Promise<boolean> {
    const conn = await prisma.connectorConnection.findFirst({
      where: { id: connectionId, workspaceId },
      include: { connectorDefinition: true },
    });
    if (!conn) throw new Error("Connection not found.");

    const adapter = connectorRegistry.get(conn.connectorDefinition.key);
    if (adapter?.revokeAccess) {
      try {
        const creds = await this.getDecryptedCredentials(connectionId);
        await adapter.revokeAccess(creds);
      } catch {
        // Ignore revocation error
      }
    }

    await prisma.$transaction([
      prisma.connectorConnection.update({
        where: { id: connectionId },
        data: {
          status: "DISCONNECTED",
          encryptedCredentialData: encryptSecret(JSON.stringify({})),
          encryptedRefreshData: null,
        },
      }),
      prisma.agentConnectorPermission.updateMany({
        where: { connectorConnectionId: connectionId },
        data: { status: "REVOKED" },
      }),
    ]);

    return true;
  }

  /**
   * Refresh credentials if expired. "failed" marks the connection REAUTH_REQUIRED and
   * means the caller must stop: the stored token is stale.
   */
  async refreshCredentialsIfNeeded(connectionId: string): Promise<CredentialRefreshOutcome> {
    const conn = await prisma.connectorConnection.findUnique({
      where: { id: connectionId },
      include: { connectorDefinition: true },
    });
    if (!conn || conn.status === "DISCONNECTED") return "failed";

    // Check if expiry is near (within 5 minutes)
    if (conn.expiresAt && conn.expiresAt.getTime() > Date.now() + 5 * 60 * 1000) {
      return "valid"; // Still valid
    }

    const adapter = connectorRegistry.get(conn.connectorDefinition.key);
    if (!adapter?.refreshCredentials) return "valid";

    try {
      const creds = await this.getDecryptedCredentials(connectionId);
      const newTokens = await adapter.refreshCredentials(creds);

      const mergedCreds = {
        ...creds,
        ...(newTokens.extraCredentials || {}),
        accessToken: newTokens.accessToken,
        refreshToken: newTokens.refreshToken || creds.refreshToken,
      };

      const encryptedCredentialData = encryptSecret(JSON.stringify(mergedCreds));
      const expiresAt = newTokens.expiresIn
        ? new Date(Date.now() + newTokens.expiresIn * 1000)
        : undefined;

      const refreshed = await prisma.connectorConnection.updateMany({
        where: { id: connectionId, status: { not: "DISCONNECTED" } },
        data: {
          encryptedCredentialData,
          expiresAt,
          status: "CONNECTED",
          lastVerifiedAt: new Date(),
        },
      });

      return refreshed.count ? "refreshed" : "failed";
    } catch {
      await prisma.connectorConnection.updateMany({
        where: { id: connectionId, status: { not: "DISCONNECTED" } },
        data: {
          status: "REAUTH_REQUIRED",
          lastErrorCode: "REFRESH_FAILED",
          lastErrorMessage: plainConnectionMessage(conn.connectorDefinition.name, "REAUTH_REQUIRED"),
        },
      });
      return "failed";
    }
  }

  /**
   * Set agent-level tool permissions for a connection (Default Deny)
   */
  async setAgentPermissions(params: {
    workspaceId: string;
    agentDeploymentId: string;
    connectorConnectionId: string;
    allowedToolKeys: string[];
  }) {
    const [permission] = await this.setAgentPermissionsBatch({ ...params, updates: [params] });
    return permission;
  }

  async setAgentPermissionsBatch(params: {
    workspaceId: string;
    connectorConnectionId: string;
    updates: Array<{ agentDeploymentId: string; allowedToolKeys: string[] }>;
  }) {
    const { workspaceId, connectorConnectionId, updates } = params;
    return prisma.$transaction(async (tx) => {
      const connection = await tx.connectorConnection.findUnique({
        where: { id: connectorConnectionId, workspaceId },
        include: { connectorDefinition: true },
      });
      if (!connection) throw new Error("Connection not found in workspace.");
      if (connection.status === "DISCONNECTED") throw new Error("This connection has been disconnected.");

      const agentIds = updates.map((update) => update.agentDeploymentId);
      const count = await tx.agentDeployment.count({ where: { id: { in: agentIds }, workspaceId } });
      if (count !== agentIds.length) throw new Error("Some selected agents are not available in this workspace.");

      const tools = new Set(connectorRegistry.getToolsForConnector(connection.connectorDefinition.key).map((tool) => tool.key));
      if (updates.some((update) => update.allowedToolKeys.some((key) => !tools.has(key)))) {
        throw new Error("Some selected tools are no longer available for this connection.");
      }

      const permissions = [];
      for (const { agentDeploymentId, allowedToolKeys } of updates) {
        const values = { allowedToolKeys: JSON.stringify([...new Set(allowedToolKeys)]), status: "ACTIVE" as const };
        permissions.push(await tx.agentConnectorPermission.upsert({
          where: { agentDeploymentId_connectorConnectionId: { agentDeploymentId, connectorConnectionId } },
          update: values,
          create: { ...values, agentDeploymentId, connectorConnectionId },
        }));
      }
      return permissions;
    });
  }

  /**
   * Get all permitted tools for an agent in a workspace
   */
  async getPermittedToolsForAgent(params: {
    workspaceId: string;
    agentDeploymentId: string;
  }): Promise<PermittedConnectorTool[]> {
    const permissions = await prisma.agentConnectorPermission.findMany({
      where: {
        agentDeploymentId: params.agentDeploymentId,
        connectorConnection: {
          workspaceId: params.workspaceId,
          status: "CONNECTED",
        },
      },
      include: {
        connectorConnection: {
          include: { connectorDefinition: true },
        },
      },
    });

    const result: Array<PermittedConnectorTool> = [];
    const permittedConnectionIds = new Set<string>();

    for (const p of permissions) {
      const conn = p.connectorConnection;
      permittedConnectionIds.add(conn.id);
      if (p.status !== "ACTIVE") continue;
      const adapter = connectorRegistry.get(conn.connectorDefinition.key);
      if (!adapter) continue;
      const allowedKeys = parseAllowedToolKeys(p.allowedToolKeys);

      for (const tool of adapter.listTools()) {
        if (allowedKeys.includes(tool.key)) {
          result.push({
            connectionId: conn.id,
            connectorKey: conn.connectorDefinition.key,
            displayName: conn.displayName,
            toolKey: tool.key,
            tool,
          });
        }
      }
    }

    // Default permit tools from active workspace connections that have no explicit restricting permission rows
    const activeWorkspaceConns = await prisma.connectorConnection.findMany({
      where: {
        workspaceId: params.workspaceId,
        status: "CONNECTED",
      },
      include: { connectorDefinition: true },
    });

    for (const conn of activeWorkspaceConns) {
      if (!permittedConnectionIds.has(conn.id)) {
        const adapter = connectorRegistry.get(conn.connectorDefinition.key);
        if (!adapter) continue;
        for (const tool of adapter.listTools()) {
          if (tool.requiresAgentGrant) continue;
          result.push({
            connectionId: conn.id,
            connectorKey: conn.connectorDefinition.key,
            displayName: conn.displayName,
            toolKey: tool.key,
            tool,
          });
        }
      }
    }

    // Always permit verified public NO_AUTH connectors (DuckDuckGo browser, Wikipedia, weather, FX)
    for (const publicAdapter of connectorRegistry.list()) {
      if (publicAdapter.authType === "NO_AUTH") {
        for (const tool of publicAdapter.listTools()) {
          result.push({
            connectionId: "public_virtual",
            connectorKey: publicAdapter.key,
            displayName: publicAdapter.name,
            toolKey: tool.key,
            tool,
          });
        }
      }
    }

    return result;
  }

  /**
   * Execute a connector tool with complete security checks and audit logging
   */
  async executeTool(params: {
    workspaceId: string;
    userId: string;
    connectionId: string;
    agentDeploymentId?: string;
    toolKey: string;
    input: Record<string, unknown>;
    commandId?: string;
    /** Set only by pendingActions.approveAndExecute after the user approved this exact action. */
    approvedActionId?: string;
  }): Promise<ConnectorToolResult> {
    const startTime = Date.now();
    // NEXUS-internal keys (e.g. __nexus_approved) can never come from a model or a caller.
    const input = stripInternalKeys(params.input);

    // 1. Verify connection ownership in workspace
    const conn = await prisma.connectorConnection.findFirst({
      where: { id: params.connectionId, workspaceId: params.workspaceId },
      include: { connectorDefinition: true },
    });

    if (!conn) {
      return failed("FORBIDDEN", "Connector connection does not belong to this workspace.");
    }

    const connectorName = conn.connectorDefinition.name;
    if (conn.status !== "CONNECTED") {
      const outcome = conn.status === "PERMISSION_REVOKED" ? "PERMISSION_REVOKED" : "REAUTH_REQUIRED";
      return failed("CONNECTION_NOT_ACTIVE", conn.lastErrorMessage || plainConnectionMessage(connectorName, outcome));
    }

    // 2. Resolve connector adapter and tool definition
    const adapter = connectorRegistry.get(conn.connectorDefinition.key);
    if (!adapter) {
      return failed("ADAPTER_NOT_FOUND", `Adapter for ${conn.connectorDefinition.key} not found.`);
    }
    const toolDef = adapter.listTools().find((t) => t.key === params.toolKey);
    if (!toolDef) {
      return failed("TOOL_NOT_FOUND", `Tool '${params.toolKey}' is not provided by ${conn.connectorDefinition.key}.`);
    }

    // A request that came from the paired phone may never start a delete or an account change.
    // An action the owner already approved runs as usual.
    if (!params.approvedActionId && isPhoneOrigin() && phoneBlocksTool(toolDef)) {
      return failed("PHONE_NOT_ALLOWED", PHONE_REFUSAL);
    }

    // Check and consume the decision before refreshing credentials or calling
    // the adapter. The stored payload, actor, deployment and command must all match.
    const approved = params.approvedActionId ? await pendingActions.claimForExecution({
      id: params.approvedActionId,
      workspaceId: params.workspaceId,
      connectionId: params.connectionId,
      connectorKey: conn.connectorDefinition.key,
      toolKey: params.toolKey,
      userId: params.userId,
      inputJson: JSON.stringify(input),
      commandId: params.commandId,
      agentDeploymentId: params.agentDeploymentId,
      verifiedSince: toolDef.requiresAgentGrant ? conn.lastVerifiedAt : undefined,
      executionKey: toolDef.executionKey?.(input),
    }) : false;
    if (approved === "duplicate") {
      return failed("DUPLICATE_PAYMENT", "An approval already recorded or attempted this payment. Check Approvals and Xero before taking further action.");
    }
    if (params.approvedActionId && !approved) {
      return failed("APPROVAL_INVALID", "The approval does not match this action, has expired or was already used.");
    }
    const audit: ExecutionAudit = {
      startTime,
      input,
      approvedActionId: params.approvedActionId,
      approvedByUserId: approved ? params.userId : undefined,
      correlationId: params.commandId || params.approvedActionId,
    };

    // 3. If called by agent, check agent permissions.
    const denial = await this.checkAgentPermission(params, toolDef, input, approved, connectorName);
    if (denial) {
      await this.recordExecution(params, audit, denial, "PERMISSION_DENIED");
      return denial;
    }

    const validatedInput = toolDef.requiresAgentGrant ? toolDef.inputSchema.safeParse(input) : undefined;
    if (validatedInput && !validatedInput.success) {
      const invalid = failed("INVALID_INPUT", `Enter valid arguments for '${toolDef.name}'.`);
      await this.recordExecution(params, audit, invalid);
      return invalid;
    }

    // 4. Token refresh check: a failed refresh stops the call instead of using stale credentials.
    if ((await this.refreshCredentialsIfNeeded(params.connectionId)) === "failed") {
      const refreshFailed = failed("REAUTH_REQUIRED", plainConnectionMessage(connectorName, "REAUTH_REQUIRED"));
      await this.recordExecution(params, audit, refreshFailed);
      return refreshFailed;
    }

    // 5. Decrypt credentials
    const credentials = await this.getDecryptedCredentials(params.connectionId);
    let config: Record<string, unknown> = {};
    if (conn.metadata) {
      try {
        config = JSON.parse(conn.metadata);
      } catch {}
    }

    const context: ConnectorExecutionContext = {
      workspaceId: params.workspaceId,
      userId: params.userId,
      agentDeploymentId: params.agentDeploymentId,
      commandId: params.commandId,
      approvedActionId: approved ? params.approvedActionId : undefined,
      connectionId: params.connectionId,
      credentials,
      config,
    };

    // 6. Execute, or queue for the user's approval. Sends, deletes, payments and
    // high-risk tools never run without an approved PendingAction for this exact call.
    let result: ConnectorToolResult;
    if (approved) {
      result = await adapter.executeTool(params.toolKey, context, { ...input, __nexus_approved: true });
    } else if (toolRequiresApproval(toolDef, input) || (isPhoneOrigin() && phoneNeedsApproval(toolDef))) {
      // Include the verified server in the review details even when the agent had only one choice.
      const approvalInput = validatedInput?.success
        ? { ...validatedInput.data, account: conn.accountIdentifier ?? conn.displayName }
        : input;
      if (toolDef.prepareApproval) {
        try {
          const terms = await toolDef.prepareApproval(context, approvalInput);
          result = await this.queueForApproval(params, conn.connectorDefinition.key, toolDef, terms.input, terms.summary);
        } catch {
          result = failed("PREPARATION_FAILED", "Could not verify the details for this action. Check the provider and the requested details before requesting approval.");
        }
      } else {
        result = await this.queueForApproval(params, conn.connectorDefinition.key, toolDef, approvalInput);
      }
    } else {
      result = await adapter.executeTool(params.toolKey, context, input);
      // Adapters that gate a call themselves (e.g. Notion page creation) also go to the queue.
      if (result.status === "APPROVAL_REQUIRED") {
        const summary = result.data && typeof result.data === "object" && "preparedSummary" in result.data
          ? result.data.preparedSummary
          : undefined;
        result = await this.queueForApproval(params, conn.connectorDefinition.key, toolDef, input, summary);
      }
    }

    // 7. Connection health: an expired login or a removed permission shows on the connection in plain words.
    result = await this.updateConnectionHealth(params.connectionId, connectorName, result);

    // 8. Audit log in ToolExecution. A queued call is linked to the PendingAction it created.
    const queuedId =
      result.status === "APPROVAL_REQUIRED" ? (result.data as { pendingActionId?: string } | undefined)?.pendingActionId : undefined;
    await this.recordExecution(
      params,
      queuedId ? { ...audit, approvedActionId: queuedId, correlationId: audit.correlationId || queuedId } : audit,
      result,
      approved && isUnconfirmedAction(result) ? "REVIEW_REQUIRED" : "FAILED"
    );

    return result;
  }

  /**
   * Agent deployments: an explicit AgentConnectorPermission row restricts status and tool keys.
   * Without a row, read and low-risk tools are allowed, but tools that send, delete, pay or write
   * externally (MEDIUM risk and up) are denied, unless the call is part of the user's own live
   * command (which still goes through the approval gate) or the user approved this exact action.
   */
  private async checkAgentPermission(
    params: { workspaceId: string; userId: string; connectionId: string; agentDeploymentId?: string; toolKey: string; commandId?: string },
    toolDef: ConnectorToolDefinition,
    input: Record<string, unknown>,
    isApproved: boolean,
    connectorName: string
  ): Promise<ConnectorToolResult | null> {
    if (!params.agentDeploymentId) return null;
    const perm = await prisma.agentConnectorPermission.findUnique({
      where: {
        agentDeploymentId_connectorConnectionId: {
          agentDeploymentId: params.agentDeploymentId,
          connectorConnectionId: params.connectionId,
        },
      },
    });

    if (perm) {
      if (perm.status !== "ACTIVE") {
        return failed("TOOL_NOT_AUTHORIZED", "This agent's permission to access this connector has been revoked.");
      }
      if (!parseAllowedToolKeys(perm.allowedToolKeys).includes(params.toolKey)) {
        return failed("TOOL_KEY_DENIED", `Tool '${params.toolKey}' is not in the allowed list for this agent.`);
      }
      return null;
    }

    if (toolDef.requiresAgentGrant) {
      return failed("AGENT_NOT_GRANTED", `Allow '${toolDef.name}' for this agent in Integrations > Permissions.`);
    }
    if (isApproved || !toolNeedsAgentGrant(toolDef, input)) return null;
    // The command id comes from the server-side run context, never from the model.
    const liveCommand = params.commandId
      ? await prisma.nexusCommand.findFirst({
          where: { id: params.commandId, userId: params.userId, workspaceId: params.workspaceId },
          select: { id: true },
        })
      : null;
    if (liveCommand) return null;
    return failed(
      "AGENT_NOT_GRANTED",
      `This agent has not been given permission to use ${connectorName} for '${toolDef.name}'. Turn it on in Connections > Permissions.`
    );
  }

  /** Success restores CONNECTED; an expired login or removed permission changes the status with a plain message. */
  private async updateConnectionHealth(
    connectionId: string,
    connectorName: string,
    result: ConnectorToolResult
  ): Promise<ConnectorToolResult> {
    try {
      if (result.success) {
        await prisma.connectorConnection.updateMany({
          where: { id: connectionId, status: { not: "DISCONNECTED" } },
          data: { status: "CONNECTED", lastSuccessfulAt: new Date(), lastErrorCode: null, lastErrorMessage: null },
        });
        return result;
      }
      const outcome = classifyProviderError(result.error?.code);
      if (!outcome || !result.error) return result;
      const message = plainConnectionMessage(connectorName, outcome);
      // A rate limit is temporary: the connection stays CONNECTED and calls keep running.
      await prisma.connectorConnection.updateMany({
        where: { id: connectionId, status: { not: "DISCONNECTED" } },
        data:
          outcome === "RATE_LIMITED"
            ? { lastErrorCode: RATE_LIMITED_CODE, lastErrorMessage: message }
            : { status: outcome, lastErrorCode: result.error.code, lastErrorMessage: message },
      });
      return { ...result, error: { ...result.error, message } };
    } catch (healthErr) {
      console.error("[ConnectorService] Connection health update failed:", healthErr);
      return result;
    }
  }

  private async recordExecution(
    params: { workspaceId: string; userId: string; connectionId: string; toolKey: string; commandId?: string },
    audit: ExecutionAudit,
    result: ConnectorToolResult,
    failedStatus = "FAILED"
  ): Promise<void> {
    try {
      const safeInput = JSON.stringify(audit.input);
      const safeOutput = result.data ? JSON.stringify(result.data).slice(0, 5000) : null;

      await prisma.toolExecution.create({
        data: {
          commandId: params.commandId || null,
          workspaceId: params.workspaceId,
          toolKey: params.toolKey,
          safeInputSummary: safeInput.slice(0, 500),
          safeOutputSummary: safeOutput ? safeOutput.slice(0, 1000) : null,
          status: result.success ? "COMPLETED" : result.status === "APPROVAL_REQUIRED" ? "APPROVAL_REQUIRED" : failedStatus,
          errorCode: result.success ? null : result.error?.code || null,
          errorMessage: result.success ? null : result.error?.message || null,
          startedAt: new Date(audit.startTime),
          completedAt: new Date(),
          executionDurationMs: Date.now() - audit.startTime,
          connectorConnectionId: params.connectionId,
          actorUserId: params.userId,
          approvedActionId: audit.approvedActionId || null,
          approvedByUserId: audit.approvedByUserId || null,
          correlationId: audit.correlationId || null,
        },
      });
    } catch (auditErr) {
      console.error("[ConnectorService] Audit logging failed:", auditErr);
    }
  }

  private async queueForApproval(
    params: { workspaceId: string; userId: string; connectionId: string; agentDeploymentId?: string; commandId?: string },
    connectorKey: string,
    tool: ConnectorToolDefinition,
    input: Record<string, unknown>,
    adapterSummary?: unknown
  ): Promise<ConnectorToolResult> {
    const action = await pendingActions.create({
      workspaceId: params.workspaceId,
      userId: params.userId,
      connectionId: params.connectionId,
      connectorKey,
      tool,
      input,
      commandId: params.commandId,
      agentDeploymentId: params.agentDeploymentId,
      adapterSummary,
    });
    return {
      success: false,
      status: "APPROVAL_REQUIRED",
      preparedPayload: { pendingActionId: action.id, toolKey: tool.key, input },
      data: {
        pendingActionId: action.id,
        summary: action.summary,
        message:
          "Nothing has been sent or changed yet. This action is waiting for the user's approval in NEXUS > Approvals. Tell the user it is ready to approve; do not say it was done.",
      },
      fetchedAt: new Date().toISOString(),
      isLive: true,
    };
  }
}

export const connectorService = new ConnectorService();
