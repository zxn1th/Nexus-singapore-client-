import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { disableTelegramChat, enableTelegramChat, telegramChatStatus } from "@/lib/nexus/telegram-chat/chat";

export const runtime = "nodejs";

const Body = z.object({ enabled: z.boolean() });

/** Whether "Chat with NEXUS on Telegram" is on, when this PC last checked the inbox, and the last problem. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json(await telegramChatStatus(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/** Switches the Telegram chat on (registers the bot with the NEXUS cloud) or off. Owners and admins only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const { enabled } = Body.parse(await readJson(request));
    if (enabled) await enableTelegramChat(workspaceId, user.id);
    else await disableTelegramChat(workspaceId);
    return json(await telegramChatStatus(workspaceId));
  } catch (error) {
    return failure(error);
  }
}
