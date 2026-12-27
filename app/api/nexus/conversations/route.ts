import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

/**
 * GET /api/nexus/conversations?workspaceId=...
 * Lists conversations for the current workspace.
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const workspaceId = req.nextUrl.searchParams.get("workspaceId");
    if (!workspaceId) {
      return NextResponse.json({ error: "workspaceId parameter required" }, { status: 400 });
    }

    await requireWorkspaceAccess(user.id, workspaceId);

    const conversations = await nexusDb.conversation.findMany({
      where: {
        workspaceId,
      },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
          take: 20,
        },
      },
    });

    return NextResponse.json({ conversations });
  } catch (error: any) {
    const status = error.statusCode || error.status || 500;
    return NextResponse.json({ error: error.message || "Failed to load conversations" }, { status });
  }
}
