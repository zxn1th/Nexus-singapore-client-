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
    const subDir = searchParams.get("subDir") || undefined;

    const files = await executionLabService.listFiles(workspaceId, runId, subDir);

    return NextResponse.json({
      success: true,
      runId,
      count: files.length,
      files,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to list files") }, { status: 500 });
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
    const { runId, path: filePath, content } = body as Record<string, unknown>;

    if (!filePath || typeof filePath !== "string") {
      return NextResponse.json({ error: "File path is required" }, { status: 400 });
    }
    if (typeof content !== "string") {
      return NextResponse.json({ error: "Content is required" }, { status: 400 });
    }

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || "default";
    const fileInfo = await executionLabService.writeFile(workspaceId, targetRunId, filePath, content);

    return NextResponse.json({
      success: true,
      file: fileInfo,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to write file") }, { status: 500 });
  }
}

export async function DELETE(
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
    const { runId, path: filePath } = body as Record<string, unknown>;

    if (typeof filePath !== "string" || !filePath) {
      return NextResponse.json({ error: "File path is required" }, { status: 400 });
    }

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || "default";
    const success = await executionLabService.deleteFile(workspaceId, targetRunId, filePath);

    return NextResponse.json({
      success,
      message: success ? "File deleted." : "File not found.",
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to delete file") }, { status: 500 });
  }
}
