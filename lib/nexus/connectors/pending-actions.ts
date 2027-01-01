import { type PendingAction, Prisma } from "@prisma/client";
import { prisma } from "../../prisma";
import { LOCAL_APPROVAL_CONNECTION, type ConnectorToolDefinition, type ConnectorToolResult } from "./core/types";
import { errorMessage } from "@/lib/error-message";

/**
 * Persisted approval queue for connector actions that must not run without the
 * user's explicit OK (send, post, reply, delete, pay). The stored inputJson is
 * the exact input that runs on approval; an approval is single use.
 */

const APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REVIEW_AFTER_MS = 10 * 60 * 1000;
const REVIEW_MESSAGE = "The provider outcome is unknown. Verify the action in the connected service before recording the result. Do not send it again.";
const MAX_SUMMARY_LENGTH = 600;
const MAX_RESULT_LENGTH = 5000;

const UNCERTAIN_ERRORS = new Set([
  "EXECUTION_ERROR", "TIMEOUT", "NETWORK_ERROR", "RESPONSE_TOO_LARGE", "OUTCOME_UNKNOWN",
  "MCP_TIMEOUT", "MCP_UNREACHABLE", "MCP_HTTP_ERROR", "MCP_ERROR",
]);

export function isUnconfirmedAction(result: ConnectorToolResult): boolean {
  const code = result.error?.code;
  return !result.success && !!code && (UNCERTAIN_ERRORS.has(code) || code.endsWith("_UNCONFIRMED"));
}

export type PendingActionStatus = "PENDING" | "APPROVED" | "EXECUTING" | "REVIEW_REQUIRED" | "REJECTED" | "EXECUTED" | "FAILED" | "EXPIRED";

function isPendingActionStatus(status: string): status is PendingActionStatus {
  return status === "PENDING" || status === "APPROVED" || status === "EXECUTING" ||
    status === "REVIEW_REQUIRED" || status === "REJECTED" ||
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

// An approval can outlive the process on either side of a provider call.
// Never replay one automatically. Scheduled posts own their own execution lifecycle.
async function flagInterruptedApprovals(workspaceId: string) {
  const cutoff = new Date(Date.now() - REVIEW_AFTER_MS);
  const stale = {
    workspaceId, status: { in: ["EXECUTING", "APPROVED"] },
    OR: [{ decidedAt: { lte: cutoff } }, { decidedAt: null, updatedAt: { lte: cutoff } }],
  };
  const candidates = await prisma.pendingAction.findMany({ where: stale, select: { id: true } });
  if (!candidates.length) return;
  const scheduled = await prisma.scheduledPost.findMany({
    where: { workspaceId, pendingActionId: { in: candidates.map((row) => row.id) } },
    select: { pendingActionId: true },
  });
  const skip = new Set(scheduled.map((row) => row.pendingActionId));
  await prisma.pendingAction.updateMany({
    where: { ...stale, id: { in: candidates.map((row) => row.id).filter((id) => !skip.has(id)) } },
    data: { status: "REVIEW_REQUIRED", errorMessage: REVIEW_MESSAGE },
  });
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
  }, client: Pick<Prisma.TransactionClient, "pendingAction"> = prisma): Promise<PendingActionView> {
    const row = await client.pendingAction.create({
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
    await flagInterruptedApprovals(workspaceId);
    const open = ["PENDING", "REVIEW_REQUIRED"];
    const rows = await prisma.pendingAction.findMany({
      where: { workspaceId, status: status ?? { notIn: open } },
      orderBy: { createdAt: "desc" },
      take: status && open.includes(status) ? undefined : 100,
    });
    if (status) return rows.map(toView);
    // Keep unresolved work visible even behind a long history of newer actions.
    const unresolved = await prisma.pendingAction.findMany({
      where: { workspaceId, status: { in: open } }, orderBy: { createdAt: "desc" },
    });
    return [...unresolved, ...rows].map(toView);
  },

  async countPending(workspaceId: string): Promise<number> {
    return prisma.pendingAction.count({ where: { workspaceId, status: "PENDING", expiresAt: { gt: new Date() } } });
  },

  /** Consume the exact decision once, including pre-approved scheduled actions. */
  async claimForExecution(params: {
    id: string; workspaceId: string; connectionId: string; connectorKey: string; toolKey: string;
    userId: string; inputJson: string; commandId?: string | null; agentDeploymentId?: string | null;
    verifiedSince?: Date | null;
    executionKey?: string | null;
  }) {
    const claimed = await prisma.pendingAction.updateMany({
      where: {
        id: params.id, workspaceId: params.workspaceId, connectionId: params.connectionId,
        connectorKey: params.connectorKey, toolKey: params.toolKey, inputJson: params.inputJson,
        decidedByUserId: params.userId, commandId: params.commandId ?? null,
        agentDeploymentId: params.agentDeploymentId ?? null,
        status: "APPROVED", expiresAt: { gt: new Date() },
        createdAt: params.verifiedSince ? { gte: params.verifiedSince } : undefined,
      },
      data: { status: "EXECUTING", executionKey: params.executionKey },
    }).catch((error: unknown) => {
      if (params.executionKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return null;
      }
      throw error;
    });
    return claimed === null ? "duplicate" : claimed.count === 1;
  },

  /** Records a verified outcome without calling the provider or changing who originally approved it. */
  async reconcile(params: { id: string; workspaceId: string; userId: string; outcome: "EXECUTED" | "FAILED" }): Promise<PendingActionView> {
    const changed = await prisma.pendingAction.updateMany({
      where: { id: params.id, workspaceId: params.workspaceId, status: "REVIEW_REQUIRED" },
      data: {
        status: params.outcome,
        executionKey: params.outcome === "FAILED" ? null : undefined,
        resultJson: JSON.stringify({ reviewedByUserId: params.userId, reviewedAt: new Date().toISOString(), outcome: params.outcome }),
        errorMessage: params.outcome === "FAILED" ? "A reviewer confirmed the action did not complete." : null,
      },
    });
    if (changed.count !== 1) throw new PendingActionError("This action is no longer awaiting review.", 409);
    return toView(await prisma.pendingAction.findUniqueOrThrow({ where: { id: params.id } }));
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
   * Reserve the decision before dispatch. The separate atomic APPROVED to
   * EXECUTING transition also protects scheduled jobs and concurrent callers.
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
        const ready = await this.claimForExecution({ ...row, userId: params.userId });
        if (ready !== true) throw new PendingActionError("This action is no longer approved.", 409);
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

    // Adapters may return transport failures as values. A lost response or
    // missing receipt cannot prove that a send did not happen.
    const uncertain = isUnconfirmedAction(result);
    await prisma.pendingAction.updateMany({
      where: { id: row.id, status: { in: ["APPROVED", "EXECUTING", "REVIEW_REQUIRED"] } },
      data: {
        status: uncertain ? "REVIEW_REQUIRED" : result.success ? "EXECUTED" : "FAILED",
        executionKey: uncertain || result.success ? undefined : null,
        executedAt: uncertain ? null : new Date(),
        resultJson: result.data !== undefined ? JSON.stringify(result.data).slice(0, MAX_RESULT_LENGTH) : null,
        errorMessage: uncertain ? REVIEW_MESSAGE : result.success ? null : result.error?.message || "The provider did not confirm the action.",
      },
    });
    return toView(await prisma.pendingAction.findUniqueOrThrow({ where: { id: row.id } }));
  },
};
