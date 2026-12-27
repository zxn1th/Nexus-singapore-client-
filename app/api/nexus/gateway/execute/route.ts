import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Retired. The in-memory gateway resolved almost none of its actions to a real tool and its
 * approval tickets did not survive a restart. Agents run connector tools through
 * connectorService.executeTool, and anything that needs approval waits as a persisted
 * PendingAction (/api/workspaces/:id/approvals).
 */
export async function POST() {
  return NextResponse.json(
    {
      error: "This endpoint has been retired. Connector actions run through NEXUS agents; approvals are in Approvals.",
      code: "GONE",
    },
    { status: 410 }
  );
}
