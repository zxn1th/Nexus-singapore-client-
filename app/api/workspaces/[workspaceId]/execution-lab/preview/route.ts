import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../_guard";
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
    const runId = searchParams.get("runId") || "default";

    const devServer = executionLabService.getDevServer(workspaceId, runId);
    if (!devServer) {
      return NextResponse.json({ active: false, server: null, devServer: null });
    }

    const isActive = devServer.status === "HEALTHY" || devServer.status === "READY";
    return NextResponse.json({
      active: isActive,
      server: devServer,
      devServer,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to get preview status") }, { status: 500 });
  }
}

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
    const { action, runId, command } = body as Record<string, unknown>;

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || "default";

    if (action === "stop") {
      const success = await executionLabService.stopDevServer(workspaceId, targetRunId);
      return NextResponse.json({ success, message: "Development server stopped.", server: null, devServer: null });
    }

    if (action === "start") {
      const serverCommand = (command && typeof command === "string" && command.trim()) ? command.trim() : "static-http-server";
      const devServer = await executionLabService.startDevServer(workspaceId, targetRunId, serverCommand);
      return NextResponse.json({
        success: true,
        server: devServer,
        devServer,
      });
    }

    return NextResponse.json({ error: "Invalid action. Must be 'start' or 'stop'." }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Preview operation failed") }, { status: 500 });
  }
}
