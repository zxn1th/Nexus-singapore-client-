import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { pendingActions, type PendingActionStatus } from "@/lib/nexus/connectors/pending-actions";

export const runtime = "nodejs";

const STATUSES: PendingActionStatus[] = ["PENDING", "APPROVED", "EXECUTING", "REVIEW_REQUIRED", "REJECTED", "EXECUTED", "FAILED", "EXPIRED"];

export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const { member } = await requireWorkspaceAccess(user.id, workspaceId);

    const requested = new URL(request.url).searchParams.get("status")?.toUpperCase();
    const status = STATUSES.find((s) => s === requested);
    const rows = await pendingActions.list(workspaceId, status);
    const actions = ["OWNER", "ADMIN"].includes(member.role) ? rows :
      rows.filter(row => !row.summary.startsWith("Customer work ·"));
    return json({ actions, pendingCount: actions.filter((a) => a.status === "PENDING").length });
  } catch (error) {
    return failure(error);
  }
}
