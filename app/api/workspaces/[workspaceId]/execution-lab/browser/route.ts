import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { executionLabBrowserRunner } from "@/lib/nexus/execution-lab/browser-runner";
import { checkExecutionLabGate } from "../_guard";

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
    const { action, runId, url } = body;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "url is required" }, { status: 400 });
    }

    const targetRunId = runId || "default";

    if (action === "screenshot") {
      try {
        const result = await executionLabService.captureScreenshot(workspaceId, targetRunId, url);
        return NextResponse.json({
          success: true,
          screenshot: result,
        });
      } catch (err: any) {
        return NextResponse.json(
          {
            success: false,
            error: err.message || "Screenshot capture failed",
            supported: executionLabBrowserRunner.isScreenshotSupported(),
          },
          { status: 502 }
        );
      }
    }

    // Default: inspect
    const inspection = await executionLabService.inspectBrowser(workspaceId, targetRunId, url);
    return NextResponse.json({
      success: true,
      inspection,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Browser operation failed" }, { status: 500 });
  }
}
