/**
 * Browser helper for deciding a persisted PendingAction from the live execution views (HUD,
 * execution panel). Approving runs the stored action once on the server; rejecting marks it
 * REJECTED so it can no longer be approved later in Approvals.
 */

import type { Execution } from "./types";

export type ApprovalDecision = "APPROVE" | "REJECT";

export interface DecidedPendingAction {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXECUTED" | "FAILED" | "EXPIRED";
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
    case "FAILED":
      return { ok: false, message: `Approved, but it did not go through: ${action.errorMessage || "the provider did not confirm it."}` };
    default:
      return { ok: false, message: `This action is now ${action.status.toLowerCase()}.` };
  }
}

/** The execution once its approval is decided: the approval prompt closes; a cancel stops the run. */
export function executionAfterDecision(execution: Execution, decision: ApprovalDecision, message: string): Execution {
  if (decision === "APPROVE") return { ...execution, pendingApproval: null, label: message };
  return {
    ...execution,
    phase: "rejected",
    status: "BLOCKED",
    label: "Cancelled by User",
    result: "Action cancelled: nothing was sent or changed.",
    pendingApproval: null,
  };
}
