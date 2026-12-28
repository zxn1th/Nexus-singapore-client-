import { apiUserWithSubscription, failure, json } from "@/lib/auth/http";
import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  context: { params: Promise<{ conversationId: string }> }
) {
  try {
    const user = await apiUserWithSubscription();
    const { conversationId } = await context.params;
    const conversation = await nexusDb.conversation.findUnique({
      where: { id: conversationId, createdById: user.id },
      include: {
        messages: {
          where: { role: { not: "SYSTEM_INTERNAL" } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!conversation) return json({ error: "Conversation not found" }, 404);
    if (conversation.workspaceId) await requireWorkspaceAccess(user.id, conversation.workspaceId);
    return json({ conversation });
  } catch (error) {
    return failure(error);
  }
}
