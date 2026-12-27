import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../../_guard";

export const runtime = "nodejs";

export async function POST(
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

    const body = (await req.json()) as any;
    const { processId, runId } = body;

    if (!processId) {
      return NextResponse.json({ error: "processId is required" }, { status: 400 });
    }

    const targetRunId = runId || "default";
    const success = await executionLabService.cancelCommand(processId, workspaceId, targetRunId);

    return NextResponse.json({
      success,
      processId,
      message: success ? "Process group cancelled." : "Process not found or already terminated.",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to cancel process" }, { status: 500 });
  }
}
