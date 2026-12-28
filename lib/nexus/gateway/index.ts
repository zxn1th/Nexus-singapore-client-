import crypto from "node:crypto";
import { UniversalActionRequest, UniversalActionResult, PendingApprovalTicket } from "./types";
import { gatewayRegistry } from "./registry";
import { credentialVault } from "./vault";
import { approvalEngine } from "./approvals";
import { gatewayAuditService, auditUserName } from "./audit";
import { checkAgentPermission } from "./permissions";
import { ConnectorRegistry } from "../connectors/registry";
import { errorMessage } from "@/lib/error-message";

export * from "./types";
export * from "./registry";
export * from "./vault";
export * from "./approvals";
export * from "./audit";
export * from "./permissions";

const legacyConnectors = new ConnectorRegistry();

export class NexusIntegrationGateway {
  /**
   * Universal Action Engine.
   * No longer reachable over HTTP (/api/nexus/gateway/execute returns 410): its bare action names
   * rarely match a connector tool key and its approval tickets live in memory. Agents call
   * connectorService.executeTool, which queues approval-class tools as persisted PendingActions.
   * Dispatches an abstract agent action to the appropriate connector with full governance
   */
  async executeAction<TParams extends Record<string, unknown>>(
    request: UniversalActionRequest<TParams>
  ): Promise<UniversalActionResult> {
    const startTime = Date.now();
    const { action, workspaceId, userId, agentKey = "nexus_core", parameters, scope } = request;

    let transactionDetails: { amountSgd?: number; confirmationCode?: string; receiptRef?: string } | undefined;

    // Helper for complete and durable audit logging across all exit paths
    // The ticket records who approved it; that is the approver, not the user running the action.
    const approvalTicket = request.confirmedApprovalId ? approvalEngine.getTicket(request.confirmedApprovalId) : undefined;
    const correlationId = request.confirmedApprovalId || `gw_${crypto.randomBytes(6).toString("hex")}`;

    const logAudit = async (
      resStatus: "SUCCESS" | "HANDOFF" | "APPROVAL_REQUIRED" | "FAILED" | "PERMISSION_DENIED",
      summary: string,
      appStatus: "NOT_REQUIRED" | "APPROVED" | "REJECTED" | "BYPASSED_DENIED" | "DENIED" = "NOT_REQUIRED",
      errCode?: string,
      errMsg?: string,
      activeIntegration?: typeof integration,
      activeCapability?: typeof capability
    ) => {
      try {
        await gatewayAuditService.record({
          timestamp: new Date().toISOString(),
          agentKey,
          agentName: agentKey.replace(/_/g, " ").toUpperCase(),
          action,
          connectorKey: activeIntegration ? activeIntegration.key : "unknown",
          connectorName: activeIntegration ? activeIntegration.name : "Unknown Connector",
          userId,
          userName: await auditUserName(userId),
          workspaceId,
          scope,
          riskLevel: activeCapability ? activeCapability.riskLevel : "LEVEL_0_READ",
          approvalStatus: appStatus,
          approvedBy: approvalTicket?.resolvedBy || null,
          approvedActionId: request.confirmedApprovalId || null,
          correlationId,
          resultStatus: resStatus,
          resultSummary: summary,
          errorCode: errCode,
          errorMessage: errMsg,
          transactionDetails,
          durationMs: Date.now() - startTime,
        });
      } catch (auditErr) {
        console.error("[GatewayAuditService] Failed to record audit log:", auditErr);
      }
    };

    // 1. Resolve connector and capability
    const integration = gatewayRegistry.resolveConnectorForAction(action);
    if (!integration) {
      await logAudit(
        "FAILED",
        `No registered connector supports universal action '${action}'.`,
        "NOT_REQUIRED",
        "ACTION_NOT_FOUND",
        `No registered connector supports universal action '${action}'.`
      );
      return {
        success: false,
        action,
        connectorKey: "unknown",
        status: "FAILED",
        error: {
          code: "ACTION_NOT_FOUND",
          message: `No registered connector supports universal action '${action}'.`,
          sanitized: true,
        },
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };
    }

    const capability = integration.capabilities.find((c) => c.action === action);
    if (!capability) {
      await logAudit(
        "FAILED",
        `Connector '${integration.name}' does not expose capability '${action}'.`,
        "NOT_REQUIRED",
        "CAPABILITY_UNSUPPORTED",
        `Connector '${integration.name}' does not expose capability '${action}'.`,
        integration
      );
      return {
        success: false,
        action,
        connectorKey: integration.key,
        status: "FAILED",
        error: {
          code: "CAPABILITY_UNSUPPORTED",
          message: `Connector '${integration.name}' does not expose capability '${action}'.`,
          sanitized: true,
        },
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };
    }

    // 2. Check if action is unsupported and requires official handoff (Section 2.D & 3 of Client Spec)
    if (!capability.supported) {
      // Generate handoff URL from template
      let handoffUrl = capability.handoffUrlTemplate || integration.providerWebsite || "https://nexusaios.space";
      for (const [k, v] of Object.entries(parameters || {})) {
        handoffUrl = handoffUrl.replace(`{${k}}`, encodeURIComponent(String(v)));
      }

      const handoffResult: UniversalActionResult = {
        success: true,
        action,
        connectorKey: integration.key,
        status: "HANDOFF_REQUIRED",
        handoff: {
          providerName: integration.name,
          url: handoffUrl,
          label: capability.handoffLabel || `Continue on ${integration.name}`,
          summary: `NEXUS found the requested option. Complete this action directly on the official ${integration.name} portal.`,
        },
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };

      await logAudit(
        "HANDOFF",
        handoffResult.handoff!.summary,
        "NOT_REQUIRED",
        undefined,
        undefined,
        integration,
        capability
      );

      return handoffResult;
    }

    // 3. RBAC & Agent Permission Check (Section 8 of Client Spec)
    const permCheck = checkAgentPermission(agentKey, integration.key, action);
    if (!permCheck.permitted) {
      await logAudit(
        "PERMISSION_DENIED",
        permCheck.reason || "Agent lacks authorization for this connector.",
        "DENIED",
        "AGENT_PERMISSION_DENIED",
        permCheck.reason,
        integration,
        capability
      );
      return {
        success: false,
        action,
        connectorKey: integration.key,
        status: "PERMISSION_DENIED",
        error: {
          code: "AGENT_PERMISSION_DENIED",
          message: permCheck.reason || "Agent lacks authorization for this connector.",
          sanitized: true,
        },
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };
    }

    // 4. Approval Engine Check (Section 5 of Client Spec)
    const requiresApproval = approvalEngine.requiresApproval(capability.riskLevel);
    if (requiresApproval && !request.confirmedApprovalId) {
      // Construct itemized details for financial or external actions
      let details: PendingApprovalTicket["details"] = {
        title: capability.displayName,
        origin: typeof parameters.origin === "string" ? parameters.origin : undefined,
        destination: typeof parameters.destination === "string" ? parameters.destination : undefined,
        date: typeof parameters.date === "string" ? parameters.date : undefined,
        passengers: typeof parameters.passengers === "number" ? parameters.passengers : undefined,
        provider: integration.name,
        rawPreparedPayload: JSON.parse(JSON.stringify(parameters)),
      };

      if (capability.riskLevel === "LEVEL_3_FINANCIAL") {
        const amount = typeof parameters.amount === "number" ? parameters.amount : typeof parameters.totalAmountSgd === "number" ? parameters.totalAmountSgd : undefined;
        if (amount !== undefined) {
          details = {
            ...details,
            totalAmountSgd: amount,
            itemizedBreakdown: Array.isArray(parameters.itemizedBreakdown)
              ? parameters.itemizedBreakdown
              : [{ item: capability.displayName, amountSgd: amount }],
            paymentMethodMasked: typeof parameters.paymentMethodMasked === "string" ? parameters.paymentMethodMasked : undefined,
          };
        }
      }

      const ticket = approvalEngine.createTicket({
        workspaceId,
        userId,
        agentKey,
        agentName: agentKey.replace(/_/g, " ").toUpperCase(),
        action,
        connectorKey: integration.key,
        riskLevel: capability.riskLevel,
        summary: `Action requires owner confirmation: ${capability.displayName} via ${integration.name}.`,
        details,
      });

      const approvalResult: UniversalActionResult = {
        success: false,
        action,
        connectorKey: integration.key,
        status: "APPROVAL_REQUIRED",
        approvalTicket: ticket,
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };

      await logAudit(
        "APPROVAL_REQUIRED",
        `Awaiting human decision for ${ticket.summary}`,
        "NOT_REQUIRED",
        undefined,
        undefined,
        integration,
        capability
      );

      return approvalResult;
    }

    // If pre-approved, atomically verify and consume ticket (single-use guarantee)
    // and strictly bind execution parameters to the approved rawPreparedPayload.
    let executionParameters: Record<string, unknown> = { ...parameters };
    if (request.confirmedApprovalId) {
      const consumption = approvalEngine.consumeTicket(
        request.confirmedApprovalId,
        workspaceId,
        userId,
        action,
        integration.key
      );
      if (!consumption.success || !consumption.ticket) {
        await logAudit(
          "FAILED",
          consumption.error || "The approval ticket provided is invalid, unapproved, expired, or already consumed.",
          "REJECTED",
          "INVALID_APPROVAL",
          consumption.error,
          integration,
          capability
        );
        return {
          success: false,
          action,
          connectorKey: integration.key,
          status: "FAILED",
          error: {
            code: "INVALID_APPROVAL",
            message: consumption.error || "The approval ticket provided is invalid, unapproved, expired, or already consumed.",
            sanitized: true,
          },
          durationMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        };
      }

      // SECURITY GUARANTEE: Live request parameters cannot substitute, mutate, or override
      // the approved payload. Execution is bound strictly to the stored rawPreparedPayload.
      executionParameters = (
        consumption.ticket.details.rawPreparedPayload
          ? JSON.parse(JSON.stringify(consumption.ticket.details.rawPreparedPayload))
          : {}
      ) as Record<string, unknown>;
    }

    // 5. Credential Resolution & Vault (Section 6 & 7 of Client Spec)
    let executionCredentials: Record<string, unknown> = {};
    let connectionId = "public_default";

    if (!integration.isPublic) {
      try {
        const vaultRes = await credentialVault.resolveCredentials({
          integrationKey: integration.key,
          workspaceId,
          userId,
          targetScope: scope,
        });

        if (vaultRes) {
          executionCredentials = vaultRes.credentials;
          connectionId = vaultRes.connectionId;
        } else {
          // If no credentials saved yet, record failure and report setup required
          await logAudit(
            "FAILED",
            `Integration '${integration.name}' requires authorization in Integration Hub before executing.`,
            "NOT_REQUIRED",
            "CREDENTIAL_REQUIRED",
            `Integration '${integration.name}' requires authorization.`,
            integration,
            capability
          );
          return {
            success: false,
            action,
            connectorKey: integration.key,
            status: "FAILED",
            error: {
              code: "CREDENTIAL_REQUIRED",
              message: `Integration '${integration.name}' requires authorization in Integration Hub before executing.`,
              sanitized: true,
            },
            durationMs: Date.now() - startTime,
            timestamp: new Date().toISOString(),
          };
        }
      } catch (vaultErr) {
        await logAudit(
          "PERMISSION_DENIED",
          errorMessage(vaultErr, "Credential vault scope check failed."),
          "DENIED",
          "SCOPE_VIOLATION",
          errorMessage(vaultErr, ""),
          integration,
          capability
        );
        return {
          success: false,
          action,
          connectorKey: integration.key,
          status: "PERMISSION_DENIED",
          error: {
            code: "SCOPE_VIOLATION",
            message: errorMessage(vaultErr, "Credential vault scope check failed."),
            sanitized: true,
          },
          durationMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        };
      }
    }

    // 6. Execute Adapter
    let executionData: unknown = null;
    const safeSummary = `Executed ${capability.displayName} successfully.`;

    const legacyAdapter = legacyConnectors.get(integration.key);
    if (legacyAdapter) {
      const adapterTools = legacyAdapter.listTools();
      // Exact action-to-tool mapping (zero fuzzy or index fallback)
      const matchedTool = adapterTools.find((t) => t.key === action);
      if (!matchedTool) {
        await logAudit(
          "FAILED",
          `Integration '${integration.name}' does not implement action '${action}'.`,
          "NOT_REQUIRED",
          "TOOL_NOT_FOUND",
          `Integration '${integration.name}' does not implement action '${action}'.`,
          integration,
          capability
        );
        return {
          success: false,
          action,
          connectorKey: integration.key,
          status: "FAILED",
          error: {
            code: "TOOL_NOT_FOUND",
            message: `Integration '${integration.name}' does not implement action '${action}'.`,
            sanitized: true,
          },
          durationMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        };
      }

      const toolResult = await legacyAdapter.executeTool(
        matchedTool.key,
        {
          workspaceId,
          userId,
          connectionId,
          credentials: executionCredentials,
          agentDeploymentId: agentKey,
        },
        executionParameters
      );

      if (!toolResult.success) {
        await logAudit(
          "FAILED",
          toolResult.error?.message || "Tool execution failed on provider endpoint.",
          request.confirmedApprovalId ? "APPROVED" : "NOT_REQUIRED",
          toolResult.error?.code || "EXECUTION_ERROR",
          toolResult.error?.message,
          integration,
          capability
        );
        return {
          success: false,
          action,
          connectorKey: integration.key,
          status: "FAILED",
          error: {
            code: toolResult.error?.code || "EXECUTION_ERROR",
            message: toolResult.error?.message || "Tool execution failed on provider endpoint.",
            sanitized: true,
          },
          durationMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        };
      }
      executionData = toolResult.data;
      if (executionData && typeof executionData === "object") {
        const d = executionData as Record<string, unknown>;
        if (d.confirmationCode || d.transactionId || d.amount) {
          const transactionId = typeof d.transactionId === "string" ? d.transactionId : undefined;
          transactionDetails = {
            amountSgd: typeof d.amount === "number" ? d.amount : typeof d.totalAmountSgd === "number" ? d.totalAmountSgd : undefined,
            confirmationCode: typeof d.confirmationCode === "string" ? d.confirmationCode : transactionId,
            receiptRef: typeof d.receiptRef === "string" ? d.receiptRef : transactionId,
          };
        }
      }
    } else {
      // Direct API execution not available: route to official handoff link or return real failure
      if (capability.handoffUrlTemplate || !capability.supported) {
        const handoffUrl = capability.handoffUrlTemplate || integration.providerWebsite || "";
        await logAudit(
          "HANDOFF",
          `Direct API execution is not supported for ${capability.displayName}; routed to official provider link.`,
          "NOT_REQUIRED",
          undefined,
          undefined,
          integration,
          capability
        );
        return {
          success: true,
          action,
          connectorKey: integration.key,
          status: "HANDOFF_REQUIRED",
          handoff: {
            providerName: integration.name,
            url: handoffUrl,
            label: capability.handoffLabel || `Continue on ${integration.name}`,
            summary: `Direct API execution is not supported for ${capability.displayName}. Please proceed via the official provider link.`,
          },
          durationMs: Date.now() - startTime,
          timestamp: new Date().toISOString(),
        };
      }

      await logAudit(
        "FAILED",
        `Connector '${integration.name}' has no active adapter implementation for action '${action}'.`,
        "NOT_REQUIRED",
        "CONNECTOR_NOT_IMPLEMENTED",
        `Connector '${integration.name}' has no active adapter implementation for action '${action}'.`,
        integration,
        capability
      );
      return {
        success: false,
        action,
        connectorKey: integration.key,
        status: "FAILED",
        error: {
          code: "CONNECTOR_NOT_IMPLEMENTED",
          message: `Connector '${integration.name}' has no active adapter implementation for action '${action}'.`,
          sanitized: true,
        },
        durationMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };
    }

    const durationMs = Date.now() - startTime;
    const finalResult: UniversalActionResult = {
      success: true,
      action,
      connectorKey: integration.key,
      status: "SUCCESS",
      data: executionData,
      durationMs,
      timestamp: new Date().toISOString(),
    };

    // 7. Record Immutable Audit Log Entry
    await logAudit(
      "SUCCESS",
      safeSummary,
      request.confirmedApprovalId ? "APPROVED" : "NOT_REQUIRED",
      undefined,
      undefined,
      integration,
      capability
    );

    return finalResult;
  }
}

export const nexusIntegrationGateway = new NexusIntegrationGateway();
