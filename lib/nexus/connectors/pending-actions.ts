import type { PendingAction } from "@prisma/client";
import { prisma } from "../../prisma";
import { LOCAL_APPROVAL_CONNECTION, type ConnectorToolDefinition, type ConnectorToolResult } from "./core/types";
import { errorMessage } from "@/lib/error-message";

/**
 * Persisted approval queue for connector actions that must not run without the
 * user's explicit OK (send, post, reply, delete, pay). The stored inputJson is
 * the exact input that runs on approval; an approval is single use.
 */

const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SUMMARY_LENGTH = 600;
const MAX_RESULT_LENGTH = 5000;

export type PendingActionStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXECUTED" | "FAILED" | "EXPIRED";

function isPendingActionStatus(status: string): status is PendingActionStatus {
  return status === "PENDING" || status === "APPROVED" || status === "REJECTED" ||
    status === "EXECUTED" || status === "FAILED" || status === "EXPIRED";
}

export interface PendingActionView {
  id: string;
  connectionId: string;
  connectorKey: string;
  toolKey: string;
  toolName: string;
  summary: string;
  input: Record<string, unknown>;
  status: PendingActionStatus;
  result: unknown;
  errorMessage: string | null;
  createdAt: string;
  decidedAt: string | null;
  executedAt: string | null;
  expiresAt: string;
}

export class PendingActionError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
    this.name = "PendingActionError";
  }
}

function describe(tool: ConnectorToolDefinition, input: Record<string, unknown>, adapterSummary?: unknown): string {
  if (typeof adapterSummary === "string" && adapterSummary.trim()) return adapterSummary.slice(0, MAX_SUMMARY_LENGTH);
  const fields = Object.entries(input)
    .filter(([, v]) => v !== undefined && v !== null && typeof v !== "object")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
  return `${tool.name}${fields ? ` (${fields})` : ""}`.slice(0, MAX_SUMMARY_LENGTH);
}

/**
 * Audit row for a human decision. A decision is not the action's outcome: APPROVED / REJECTED
 * rows say who decided, and the run that follows an approval writes its own row
 * (COMPLETED / FAILED) through connectorService.executeTool with the same correlation id.
 */
async function recordDecision(row: PendingAction, decision: "APPROVED" | "REJECTED", userId: string): Promise<void> {
  try {
    await prisma.toolExecution.create({
      data: {
        commandId: row.commandId || null,
        workspaceId: row.workspaceId,
        toolKey: row.toolKey,
        connectorConnectionId: row.connectionId,
        status: decision,
        safeInputSummary: JSON.stringify({ decision, summary: row.summary }).slice(0, 500),
        startedAt: new Date(),
        completedAt: new Date(),
        executionDurationMs: 0,
        actorUserId: userId,
        approvedActionId: row.id,
        approvedByUserId: decision === "APPROVED" ? userId : null,
        correlationId: row.commandId || row.id,
      },
    });
  } catch (err) {
    console.error("[PendingActions] Decision audit failed:", err);
  }
}

function toView(row: PendingAction): PendingActionView {
  const parse = (text: string | null): unknown => {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  const input = parse(row.inputJson);
  return {
    id: row.id,
    connectionId: row.connectionId,
    connectorKey: row.connectorKey,
    toolKey: row.toolKey,
    toolName: row.toolName,
    summary: row.summary,
    input: input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {},
    status: isPendingActionStatus(row.status) ? row.status : "FAILED",
    result: parse(row.resultJson),
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    executedAt: row.executedAt ? row.executedAt.toISOString() : null,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export const pendingActions = {
  async create(params: {
    workspaceId: string;
    userId: string;
    connectionId: string;
    connectorKey: string;
    tool: ConnectorToolDefinition;
    input: Record<string, unknown>;
    commandId?: string;
    agentDeploymentId?: string;
    adapterSummary?: unknown;
  }): Promise<PendingActionView> {
    const row = await prisma.pendingAction.create({
      data: {
        workspaceId: params.workspaceId,
        requestedByUserId: params.userId,
        connectionId: params.connectionId,
        connectorKey: params.connectorKey,
        toolKey: params.tool.key,
        toolName: params.tool.name,
        summary: describe(params.tool, params.input, params.adapterSummary),
        inputJson: JSON.stringify(params.input),
        commandId: params.commandId,
        agentDeploymentId: params.agentDeploymentId,
        expiresAt: new Date(Date.now() + APPROVAL_TTL_MS),
      },
    });
    return toView(row);
  },

  async list(workspaceId: string, status?: PendingActionStatus): Promise<PendingActionView[]> {
    await prisma.pendingAction.updateMany({
      where: { workspaceId, status: "PENDING", expiresAt: { lte: new Date() } },
      data: { status: "EXPIRED" },
    });
    const rows = await prisma.pendingAction.findMany({
      where: { workspaceId, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map(toView);
  },

  async countPending(workspaceId: string): Promise<number> {
    return prisma.pendingAction.count({ where: { workspaceId, status: "PENDING", expiresAt: { gt: new Date() } } });
  },

  /** Loads an approved, not yet executed action for the trusted execution path. */
  async getApprovedForExecution(id: string, workspaceId: string) {
    return prisma.pendingAction.findFirst({ where: { id, workspaceId, status: "APPROVED" } });
  },

  async reject(params: { id: string; workspaceId: string; userId: string }): Promise<PendingActionView> {
    const claimed = await prisma.pendingAction.updateMany({
      where: { id: params.id, workspaceId: params.workspaceId, status: "PENDING" },
      data: { status: "REJECTED", decidedByUserId: params.userId, decidedAt: new Date() },
    });
    if (claimed.count !== 1) throw new PendingActionError("This action is no longer waiting for approval.", 409);
    const row = await prisma.pendingAction.findUniqueOrThrow({ where: { id: params.id } });
    await recordDecision(row, "REJECTED", params.userId);
    return toView(row);
  },

  /**
   * Approves once and runs the stored input exactly. The status flip from PENDING
   * to APPROVED is atomic, so a double click or replay cannot run it twice.
   */
  async approveAndExecute(params: { id: string; workspaceId: string; userId: string }): Promise<PendingActionView> {
    const claimed = await prisma.pendingAction.updateMany({
      where: { id: params.id, workspaceId: params.workspaceId, status: "PENDING", expiresAt: { gt: new Date() } },
      data: { status: "APPROVED", decidedByUserId: params.userId, decidedAt: new Date() },
    });
    if (claimed.count !== 1) throw new PendingActionError("This action is no longer waiting for approval (already decided or expired).", 409);

    const row = await prisma.pendingAction.findUniqueOrThrow({ where: { id: params.id } });
    await recordDecision(row, "APPROVED", params.userId);
    let result: ConnectorToolResult;
    try {
      if (row.connectionId === LOCAL_APPROVAL_CONNECTION) {
        // Queued by a no-login connector's own tool (e.g. an incident report): run it through that connector.
        const { connectorRegistry } = await import("./registry");
        const adapter = connectorRegistry.get(row.connectorKey);
        if (!adapter?.executeApproved || adapter.authType !== "NO_AUTH") throw new Error(`${row.connectorKey} cannot run approved actions.`);
        result = await adapter.executeApproved(
          row.toolKey,
          { workspaceId: row.workspaceId, userId: params.userId, connectionId: row.connectionId, commandId: row.commandId || undefined, credentials: {} },
          JSON.parse(row.inputJson)
        );
      } else {
      const { connectorService } = await import("./service");
      result = await connectorService.executeTool({
        workspaceId: row.workspaceId,
        userId: params.userId,
        connectionId: row.connectionId,
        agentDeploymentId: row.agentDeploymentId || undefined,
        toolKey: row.toolKey,
        input: JSON.parse(row.inputJson),
        commandId: row.commandId || undefined,
        approvedActionId: row.id,
      });
      }
    } catch (err) {
      result = {
        success: false,
        status: "FAILED",
        error: { code: "EXECUTION_ERROR", message: errorMessage(err, "Execution failed.") },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }

    const updated = await prisma.pendingAction.update({
      where: { id: row.id },
      data: {
        status: result.success ? "EXECUTED" : "FAILED",
        executedAt: new Date(),
        resultJson: result.data !== undefined ? JSON.stringify(result.data).slice(0, MAX_RESULT_LENGTH) : null,
        errorMessage: result.success ? null : result.error?.message || "The provider did not confirm the action.",
      },
    });
    return toView(updated);
  },
};
