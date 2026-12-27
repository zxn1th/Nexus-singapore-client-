import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { MAX_RETENTION, MIN_RETENTION, PHOTO_MODES, deleteAllChatData, getChatSettings, saveChatSettings } from "@/lib/nexus/chat-reader/store";
import { weeklyView } from "@/lib/nexus/chat-reader/summary";

export const runtime = "nodejs";

/** Weekly chat summary. Work chats are the owner's alone: every route here is owner-only. */

const Settings = z.object({
  acceptNotice: z.literal(true).optional(),
  photosMode: z.enum(PHOTO_MODES).optional(),
  retentionDays: z.coerce.number().int().min(MIN_RETENTION).max(MAX_RETENTION).optional(),
});
const DeleteAll = z.object({ confirm: z.literal("DELETE") });

/** Settings and the weekly view (?week=YYYY-MM-DD). */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const week = new URL(request.url).searchParams.get("week") || undefined;
    const settings = await getChatSettings(workspaceId);
    return json({ settings, view: settings.noticeAccepted ? await weeklyView(workspaceId, week) : null });
  } catch (error) {
    return failure(error);
  }
}

/** Accept the one-time notice, or change the photos setting or how long items are kept. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    return json({ settings: await saveChatSettings(workspaceId, user.id, Settings.parse(await readJson(request))) });
  } catch (error) {
    return failure(error);
  }
}

/** "Delete all chat items now": items, import records and any export files still on this PC. */
export async function DELETE(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    DeleteAll.parse(await readJson(request));
    return json({ deleted: await deleteAllChatData(workspaceId) });
  } catch (error) {
    return failure(error);
  }
}
