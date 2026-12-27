import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { checkExecutionLabGate } from "../_guard";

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
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to get preview status" }, { status: 500 });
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

    const body = (await req.json()) as any;
    const { action, runId, command } = body;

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
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Preview operation failed" }, { status: 500 });
  }
}
