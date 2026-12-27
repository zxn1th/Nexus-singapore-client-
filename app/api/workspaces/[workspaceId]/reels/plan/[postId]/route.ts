import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { skipPost, updatePlannedCaption } from "@/lib/nexus/reels/scheduler";

export const runtime = "nodejs";

const Body = z.union([
  z.object({ action: z.literal("skip") }),
  z.object({ action: z.literal("caption"), caption: z.string().max(2200) }),
]);

/** Edit the caption of a not-yet-approved reel, or skip a reel. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string; postId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, postId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));
    if (body.action === "skip") await skipPost(workspaceId, postId);
    else await updatePlannedCaption(workspaceId, postId, body.caption);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
