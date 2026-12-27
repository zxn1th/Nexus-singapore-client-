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
    const subDir = searchParams.get("subDir") || undefined;

    const files = await executionLabService.listFiles(workspaceId, runId, subDir);

    return NextResponse.json({
      success: true,
      runId,
      count: files.length,
      files,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to list files" }, { status: 500 });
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
    const { runId, path: filePath, content } = body;

    if (!filePath || typeof filePath !== "string") {
      return NextResponse.json({ error: "File path is required" }, { status: 400 });
    }
    if (content === undefined) {
      return NextResponse.json({ error: "Content is required" }, { status: 400 });
    }

    const targetRunId = runId || "default";
    const fileInfo = await executionLabService.writeFile(workspaceId, targetRunId, filePath, content);

    return NextResponse.json({
      success: true,
      file: fileInfo,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to write file" }, { status: 500 });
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

    const body = (await req.json()) as any;
    const { runId, path: filePath } = body;

    if (!filePath) {
      return NextResponse.json({ error: "File path is required" }, { status: 400 });
    }

    const targetRunId = runId || "default";
    const success = await executionLabService.deleteFile(workspaceId, targetRunId, filePath);

    return NextResponse.json({
      success,
      message: success ? "File deleted." : "File not found.",
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to delete file" }, { status: 500 });
  }
}
