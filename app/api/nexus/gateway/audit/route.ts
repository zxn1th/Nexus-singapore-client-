import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { gatewayAuditService } from "@/lib/nexus/gateway/audit";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { errorMessage } from "@/lib/error-message";
import { errorNumber } from "@/lib/error-details";

export const runtime = "nodejs";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Audit rows include other users' identities (e.g. approver emails), so they are scoped to one
    // workspace and readable only by its owners and admins (the same roles that decide approvals).
    const workspaceId = req.nextUrl.searchParams.get("workspaceId");
    if (!workspaceId) {
      return NextResponse.json({ error: "workspaceId parameter is required." }, { status: 400 });
    }
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const requested = parseInt(req.nextUrl.searchParams.get("limit") || String(DEFAULT_LIMIT), 10);
    const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), MAX_LIMIT) : DEFAULT_LIMIT;

    const logs = await gatewayAuditService.listRecent(workspaceId, limit);

    return NextResponse.json({
      success: true,
      logs,
      count: logs.length,
    });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error, "Failed to retrieve audit log") }, { status: errorNumber(error, "status") || 500 });
  }
}
