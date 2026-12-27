import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { setItemClosed, setReminderDone } from "@/lib/nexus/chat-reader/store";

export const runtime = "nodejs";

const Body = z.object({ closed: z.boolean().optional(), reminderDone: z.boolean().optional() });

/** Mark an issue closed (or open again), or a reminder done. Owner only, this workspace only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string; itemId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, itemId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const body = Body.parse(await readJson(request));
    if (body.closed !== undefined) await setItemClosed(workspaceId, itemId, user.id, body.closed);
    if (body.reminderDone !== undefined) await setReminderDone(workspaceId, itemId, body.reminderDone);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
