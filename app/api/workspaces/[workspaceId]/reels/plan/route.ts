import { apiUser, failure, json } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { addDays, localDate, planDay } from "@/lib/nexus/reels/scheduler";

export const runtime = "nodejs";

/** Today's and tomorrow's reel plan (planned on demand). */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const today = localDate();
    const tomorrow = addDays(today, 1);
    await planDay(workspaceId, today);
    await planDay(workspaceId, tomorrow);
    const posts = await prisma.scheduledPost.findMany({
      where: { workspaceId, date: { in: [today, tomorrow] } },
      orderBy: [{ date: "asc" }, { time: "asc" }, { account: "asc" }],
    });
    return json({ today, tomorrow, posts });
  } catch (error) {
    return failure(error);
  }
}
