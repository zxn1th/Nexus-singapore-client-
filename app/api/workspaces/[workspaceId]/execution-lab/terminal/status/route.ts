import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabProcessRunner } from "@/lib/nexus/execution-lab/process-runner";
import { checkExecutionLabGate } from "../../_guard";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const blocked = checkExecutionLabGate();
  if (blocked) return blocked;

  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { workspaceId } = await context.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const { searchParams } = new URL(req.url);
    const processId = searchParams.get("processId");

    if (!processId) {
      return NextResponse.json({ error: "processId is required" }, { status: 400 });
    }

    const state = executionLabProcessRunner.getProcessStatus(processId, workspaceId, searchParams.get("runId") || "default");
    if (!state) {
      return NextResponse.json({ error: "Process not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      process: state,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to get process status") }, { status: 500 });
  }
}
