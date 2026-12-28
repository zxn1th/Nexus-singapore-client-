import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabWorkspaceManager } from "@/lib/nexus/execution-lab/workspace-manager";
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
    const runId = searchParams.get("runId") || "default";
    const filePath = searchParams.get("path");
    const raw = searchParams.get("raw") === "true";

    if (!filePath) {
      return NextResponse.json({ error: "path parameter is required" }, { status: 400 });
    }

    const safePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, filePath);
    if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const ext = path.extname(safePath).toLowerCase();

    // If raw binary request or image/screenshot
    if (raw || ext === ".png" || ext === ".jpg" || ext === ".jpeg" || ext === ".webp") {
      const buffer = await fs.promises.readFile(safePath);
      const mime = ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
      return new NextResponse(buffer, {
        headers: {
          "Content-Type": mime,
          "Cache-Control": "private, max-age=60",
        },
      });
    }

    const result = await executionLabWorkspaceManager.readFile(workspaceId, runId, filePath);
    return NextResponse.json({
      success: true,
      path: filePath,
      content: result.content,
      sizeBytes: result.sizeBytes,
      isTruncated: result.isTruncated,
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to read file") }, { status: 500 });
  }
}
