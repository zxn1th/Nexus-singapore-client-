import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { removeLibraryItem, setHold, updateLibraryCaption } from "@/lib/nexus/reels/reel-library";

export const runtime = "nodejs";

const Body = z.union([
  z.object({ action: z.literal("hold"), onHold: z.boolean() }),
  z.object({ action: z.literal("caption"), caption: z.string().max(2200) }),
]);

type Params = { params: Promise<{ workspaceId: string; itemId: string }> };

/** Hold or release a library video, or change its caption. */
export async function POST(request: Request, props: Params) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, itemId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));
    if (body.action === "hold") await setHold(workspaceId, itemId, body.onHold);
    else await updateLibraryCaption(workspaceId, itemId, body.caption);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

/** Removes NEXUS's copy of the video (the user's original file is not touched). */
export async function DELETE(request: Request, props: Params) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, itemId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    await removeLibraryItem(workspaceId, itemId);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
