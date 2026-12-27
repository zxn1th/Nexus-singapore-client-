import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Retired with the in-memory gateway tickets, which were lost on restart. Approvals are
 * persisted PendingActions: list them with GET /api/workspaces/:id/approvals and decide one
 * with POST /api/workspaces/:id/approvals/:actionId { decision: "APPROVE" | "REJECT" }.
 */
const GONE = {
  error: "This endpoint has been retired. Use /api/workspaces/:workspaceId/approvals instead.",
  code: "GONE",
};

export async function GET() {
  return NextResponse.json(GONE, { status: 410 });
}

export async function POST() {
  return NextResponse.json(GONE, { status: 410 });
}
