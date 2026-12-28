import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";
import { executionLabBrowserRunner } from "@/lib/nexus/execution-lab/browser-runner";
import { checkExecutionLabGate } from "../_guard";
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
    const { action, runId, url } = body as Record<string, unknown>;

    if (!url || typeof url !== "string") {
      return NextResponse.json({ error: "url is required" }, { status: 400 });
    }

    if (runId != null && typeof runId !== "string") {
      return NextResponse.json({ error: "Invalid runId" }, { status: 400 });
    }
    const targetRunId = runId || "default";

    if (action === "screenshot") {
      try {
        const result = await executionLabService.captureScreenshot(workspaceId, targetRunId, url);
        return NextResponse.json({
          success: true,
          screenshot: result,
        });
      } catch (err) {
        return NextResponse.json(
          {
            success: false,
            error: errorMessage(err, "Screenshot capture failed"),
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
  } catch (err) {
    return NextResponse.json({ error: errorMessage(err, "Browser operation failed") }, { status: 500 });
  }
}
