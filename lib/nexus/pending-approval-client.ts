/**
 * Browser helper for deciding a persisted PendingAction from the live execution views (HUD,
 * execution panel). Approving runs the stored action once on the server; rejecting marks it
 * REJECTED so it can no longer be approved later in Approvals.
 */

import type { Execution } from "./types";
import type { PendingActionStatus } from "./connectors/pending-actions";

export type ApprovalDecision = "APPROVE" | "REJECT";

export interface DecidedPendingAction {
  id: string;
  status: PendingActionStatus;
  summary: string;
  errorMessage: string | null;
}

export function pendingActionDecisionUrl(workspaceId: string, pendingActionId: string): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/approvals/${encodeURIComponent(pendingActionId)}`;
}

export async function decidePendingAction(
  params: { workspaceId: string; pendingActionId: string; decision: ApprovalDecision },
  fetchImpl: typeof fetch = fetch
): Promise<DecidedPendingAction> {
  const res = await fetchImpl(pendingActionDecisionUrl(params.workspaceId, params.pendingActionId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision: params.decision }),
  });
  const body = (await res.json().catch(() => ({}))) as { action?: DecidedPendingAction; error?: string };
  if (!res.ok || !body.action) {
    throw new Error(body.error || "The decision could not be saved. Open Approvals to try again.");
  }
  return body.action;
}

/** What happened, in the words shown next to the buttons. */
export function describeDecidedAction(action: DecidedPendingAction): { ok: boolean; message: string } {
  switch (action.status) {
    case "EXECUTED":
      return { ok: true, message: "Approved. The action ran." };
    case "REJECTED":
      return { ok: true, message: "Cancelled. Nothing was sent or changed." };
    case "REVIEW_REQUIRED":
      return { ok: false, message: "The provider outcome is unknown. Check the connected service, then record the outcome in Approvals. Do not send again." };
    case "EXECUTING":
    case "APPROVED":
      return { ok: false, message: "The action is still being processed. Check Approvals before retrying." };
    case "FAILED":
      return { ok: false, message: `Approved, but it did not go through: ${action.errorMessage || "the provider did not confirm it."}` };
    default:
      return { ok: false, message: `This action is now ${action.status.toLowerCase()}.` };
  }
}

/** The execution once its approval is decided: the approval prompt closes; a cancel stops the run. */
export function executionAfterDecision(execution: Execution, action: DecidedPendingAction): Execution {
  // A delayed response must never resolve a different command's approval.
  if (execution.pendingApproval?.pendingActionId !== action.id || action.status === "PENDING") return execution;
  const { message } = describeDecidedAction(action);
  const completed = action.status === "EXECUTED";
  if (["REVIEW_REQUIRED", "EXECUTING", "APPROVED"].includes(action.status)) {
    // End the inline prompt so the worker cannot re-approve an uncertain send.
    return { ...execution, phase: "complete", status: "REVIEW_REQUIRED", label: message, result: message, pendingApproval: null };
  }
  return {
    ...execution,
    phase: completed ? "complete" : "rejected",
    status: completed ? "COMPLETED" : action.status === "REJECTED" ? "CANCELLED" : "FAILED",
    label: message,
    result: message,
    pendingApproval: null,
  };
}

/** A late provider response must never open a result over a newer command. */
export function decisionUpdate(current: Execution | null, action: DecidedPendingAction) {
  if (!current || current.pendingApproval?.pendingActionId !== action.id) return {};
  const execution = executionAfterDecision(current, action);
  return execution.status === "REVIEW_REQUIRED"
    ? { execution, resultWindowOpen: true, resultWindowMinimized: false, agentWorkspaceOpen: false }
    : { execution };
}
