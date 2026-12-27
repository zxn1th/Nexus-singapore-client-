import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { approveDay } from "@/lib/nexus/reels/scheduler";

export const runtime = "nodejs";

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

/** One approval for a whole day of planned reels (owners and admins). */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const { date } = Body.parse(await readJson(request));
    return json(await approveDay(workspaceId, date, user.id));
  } catch (error) {
    return failure(error);
  }
}
