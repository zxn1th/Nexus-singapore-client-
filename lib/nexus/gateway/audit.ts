import crypto from "node:crypto";
import { z } from "zod";
import type { GatewayAuditLogEntry } from "./types";
import { prisma } from "../../prisma";

/**
 * NEXUS Audit Log System (Section 10 of Client Spec)
 * Persists immutable action history for compliance, enterprise governance,
 * and user inspection in the Live Execution Panel.
 */

// In-memory cache for fast UI updates + DB persistence
const AUDIT_CACHE: GatewayAuditLogEntry[] = [];

const auditInput = z.object({
  userId: z.string().optional(),
  agent: z.string().optional(),
  user: z.string().optional(),
  scope: z.enum(["PERSONAL", "ORGANIZATION", "PROJECT"]).optional(),
  riskLevel: z.enum(["LEVEL_0_READ", "LEVEL_1_LOW_RISK_WRITE", "LEVEL_2_EXTERNAL_COMMUNICATION", "LEVEL_3_FINANCIAL"]).optional(),
  approval: z.enum(["NOT_REQUIRED", "APPROVED", "REJECTED", "BYPASSED_DENIED", "DENIED"]).optional(),
  approvedBy: z.string().nullish(),
  summary: z.string().optional(),
});
const auditOutput = z.object({
  summary: z.string().optional(),
  transaction: z.object({
    amountSgd: z.number().optional(),
    confirmationCode: z.string().optional(),
    receiptRef: z.string().optional(),
  }).nullish(),
});
const auditStatus = z.enum(["SUCCESS", "HANDOFF", "APPROVAL_REQUIRED", "FAILED", "PERMISSION_DENIED", "APPROVED", "REJECTED", "REQUESTED", "RUNNING"]);

function readAuditSummary<T>(value: string | null, schema: z.ZodType<T>): T | undefined {
  if (!value) return undefined;
  try {
    return schema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}

type AuditUser = { displayName: string | null; firstName: string | null; email: string };

function displayName(user: AuditUser | null | undefined, fallback: string): string {
  return user?.displayName || user?.firstName || user?.email || fallback;
}

/** The person's name for an audit row (display name, first name or email), never a placeholder. */
export async function auditUserName(userId: string | null | undefined): Promise<string> {
  if (!userId) return "Unknown user";
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true, firstName: true, email: true } });
    return displayName(user, userId);
  } catch {
    return userId;
  }
}

export class GatewayAuditService {
  async record(entry: Omit<GatewayAuditLogEntry, "id">): Promise<GatewayAuditLogEntry> {
    const id = `audit_${crypto.randomBytes(8).toString("hex")}`;
    const fullEntry: GatewayAuditLogEntry = {
      id,
      ...entry,
    };

    AUDIT_CACHE.unshift(fullEntry);
    if (AUDIT_CACHE.length > 500) {
      AUDIT_CACHE.pop();
    }

    // Persist to Prisma ToolExecution for durable storage
    try {
      await prisma.toolExecution.create({
        data: {
          commandId: entry.correlationId || null,
          correlationId: entry.correlationId || null,
          actorUserId: entry.userId || null,
          approvedActionId: entry.approvedActionId || null,
          approvedByUserId: entry.approvedBy || null,
          workspaceId: entry.workspaceId,
          toolKey: `${entry.connectorKey}.${entry.action}`,
          status: entry.resultStatus === "SUCCESS" ? "COMPLETED" : entry.resultStatus,
          safeInputSummary: JSON.stringify({
            agent: entry.agentName,
            user: entry.userName,
            userId: entry.userId,
            scope: entry.scope,
            riskLevel: entry.riskLevel,
            approval: entry.approvalStatus,
            approvedBy: entry.approvedBy || null,
          }),
          safeOutputSummary: JSON.stringify({
            summary: entry.resultSummary,
            errorCode: entry.errorCode || null,
            errorMessage: entry.errorMessage || null,
            transaction: entry.transactionDetails || null,
          }),
          errorCode: entry.errorCode || null,
          errorMessage: entry.errorMessage || (entry.resultStatus === "FAILED" ? entry.resultSummary : null),
          executionDurationMs: entry.durationMs,
          startedAt: new Date(new Date(entry.timestamp).getTime() - entry.durationMs),
          completedAt: new Date(entry.timestamp),
        },
      });
    } catch (err) {
      console.error("[GatewayAuditService] Critical: Failed to persist tool execution to DB:", err);
    }

    return fullEntry;
  }

  async listRecent(workspaceId?: string, limit = 50): Promise<GatewayAuditLogEntry[]> {
    try {
      const records = await prisma.toolExecution.findMany({
        where: workspaceId ? { workspaceId } : undefined,
        orderBy: { startedAt: "desc" },
        take: limit,
      });

      if (records.length > 0) {
        const userIds = Array.from(
          new Set(records.flatMap((r) => [r.actorUserId, r.approvedByUserId]).filter((id): id is string => Boolean(id)))
        );
        const users = userIds.length
          ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true, firstName: true, email: true } })
          : [];
        const usersById = new Map(users.map((u) => [u.id, u]));

        return records.map((r) => {
          const inputData = readAuditSummary(r.safeInputSummary, auditInput);
          const outputData = readAuditSummary(r.safeOutputSummary, auditOutput);

          const parts = r.toolKey.split(".");
          const connectorKey = parts[0] || "connector";
          const action = parts.slice(1).join(".") || r.toolKey;

          const actorId = r.actorUserId || inputData?.userId || null;
          return {
            id: r.id,
            timestamp: (r.completedAt || r.startedAt).toISOString(),
            agentKey: inputData?.agent || "gateway",
            agentName: inputData?.agent || "Gateway Agent",
            action,
            connectorKey,
            connectorName: connectorKey.replace(/_/g, " ").toUpperCase(),
            userId: actorId || "system",
            userName: actorId ? displayName(usersById.get(actorId), inputData?.user || actorId) : inputData?.user || "NEXUS (no user)",
            workspaceId: r.workspaceId,
            scope: inputData?.scope || "PERSONAL",
            riskLevel: inputData?.riskLevel || "LEVEL_0_READ",
            approvalStatus:
              r.status === "APPROVED" || r.status === "REJECTED" ? r.status : r.approvedByUserId ? "APPROVED" : inputData?.approval || "NOT_REQUIRED",
            approvedBy: r.approvedByUserId
              ? displayName(usersById.get(r.approvedByUserId), r.approvedByUserId)
              : inputData?.approvedBy || null,
            approvedActionId: r.approvedActionId || null,
            correlationId: r.correlationId || null,
            resultStatus: r.status === "COMPLETED" ? "SUCCESS" : auditStatus.safeParse(r.status).data ?? "FAILED",
            resultSummary:
              r.status === "APPROVED" || r.status === "REJECTED"
                ? `${r.status === "APPROVED" ? "Approved" : "Rejected"}: ${inputData?.summary || r.toolKey}`
                : outputData?.summary || r.errorMessage || (r.status === "COMPLETED" ? "Action completed." : r.status),
            errorCode: r.errorCode || undefined,
            errorMessage: r.errorMessage || undefined,
            transactionDetails: outputData?.transaction || undefined,
            durationMs: r.executionDurationMs || 0,
          };
        });
      }
    } catch (dbErr) {
      console.warn("[GatewayAuditService] DB listRecent query failed, falling back to cache:", dbErr);
    }

    if (workspaceId) {
      return AUDIT_CACHE.filter((e) => e.workspaceId === workspaceId).slice(0, limit);
    }
    return AUDIT_CACHE.slice(0, limit);
  }
}

export const gatewayAuditService = new GatewayAuditService();
