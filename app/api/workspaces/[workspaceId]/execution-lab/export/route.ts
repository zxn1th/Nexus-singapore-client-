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

    const zipBuffer = await executionLabService.exportProjectZip(workspaceId, runId);

    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="nexus_project_${runId}.zip"`,
        "Content-Length": String(zipBuffer.length),
      },
    });
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Failed to export project ZIP") }, { status: 500 });
  }
}
