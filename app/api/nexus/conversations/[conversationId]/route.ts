import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

/**
 * GET /api/nexus/conversations/[conversationId]
 * Retrieves full details for a conversation with isolation verification.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ conversationId: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { conversationId } = await context.params;

    const conversation = await nexusDb.conversation.findUnique({
      where: { id: conversationId },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    // If conversation belongs to a workspace, verify membership
    if (conversation.workspaceId) {
      await requireWorkspaceAccess(user.id, conversation.workspaceId);
    } else {
      // Global conversation: must belong to the user who created it
      if (conversation.createdById !== user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    return NextResponse.json({ conversation });
  } catch (error: any) {
    const status = error.statusCode || error.status || 500;
    return NextResponse.json({ error: error.message || "Failed to load conversation" }, { status });
  }
}
