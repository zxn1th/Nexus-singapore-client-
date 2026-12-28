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
    const { command, runId, timeoutMs } = body as Record<string, unknown>;

    if (!command || typeof command !== "string" || !command.trim()) {
      return NextResponse.json({ error: "Command is required" }, { status: 400 });
    }

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || `run_${Date.now()}`;
    const result = await executionLabService.runCommand(workspaceId, targetRunId, command.trim(), {
      timeoutMs: typeof timeoutMs === "number" && Number.isFinite(timeoutMs) ? timeoutMs : undefined,
    });

    return NextResponse.json({
      success: result.status === "COMPLETED",
      runId: targetRunId,
      process: result,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to execute command in sandbox") }, { status: 500 });
  }
}
