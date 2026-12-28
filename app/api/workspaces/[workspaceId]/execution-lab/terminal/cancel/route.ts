import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../../_guard";
import { errorMessage } from "@/lib/error-message";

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

    const body: unknown = await req.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { processId, runId } = body as Record<string, unknown>;

    if (typeof processId !== "string" || !processId) {
      return NextResponse.json({ error: "processId is required" }, { status: 400 });
    }

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || "default";
    const success = await executionLabService.cancelCommand(processId, workspaceId, targetRunId);

    return NextResponse.json({
      success,
      processId,
      message: success ? "Process group cancelled." : "Process not found or already terminated.",
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to cancel process") }, { status: 500 });
  }
}
