import type { NextRequest } from "next/server";
import { apiUser, failure, json } from "@/lib/auth/http";
import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const user = await apiUser();
    const workspaceId = req.nextUrl.searchParams.get("workspaceId");
    if (!workspaceId) return json({ error: "workspaceId parameter required" }, 400);
    await requireWorkspaceAccess(user.id, workspaceId);

    const conversations = await nexusDb.conversation.findMany({
      where: { workspaceId, createdById: user.id },
      orderBy: { updatedAt: "desc" },
      take: 20,
      include: {
        messages: {
          where: { role: { not: "SYSTEM_INTERNAL" } },
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });
    for (const conversation of conversations) conversation.messages.reverse();
    return json({ conversations });
  } catch (error) {
    return failure(error);
  }
}
