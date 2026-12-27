import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { getBriefSettings, listBriefs, saveBriefSettings, telegramReadiness } from "@/lib/nexus/brief/service";
import { cloudBriefState } from "@/lib/nexus/brief/cloud";

export const runtime = "nodejs";

const Body = z.object({
  enabled: z.boolean().optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time like 08:00 (24-hour clock).").optional(),
  sendTelegram: z.boolean().optional(),
  telegramChatId: z
    .string()
    .max(64)
    .regex(/^(-?\d{1,20}|@[A-Za-z0-9_]{4,40})?$/, "A Telegram chat ID is a number (like 987654321) or @yourchannel.")
    .nullable()
    .optional(),
});

async function view(workspaceId: string) {
  const [settings, briefs, telegram] = await Promise.all([getBriefSettings(workspaceId), listBriefs(workspaceId), telegramReadiness(workspaceId)]);
  return { settings, briefs, telegram, cloud: cloudBriefState(workspaceId) };
}

/** The daily brief settings, the last two weeks of briefs, and whether Telegram is ready. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/** Owners and admins switch the brief on or off, pick its time, and choose whether it goes to Telegram. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));
    await saveBriefSettings(workspaceId, user.id, body);
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}
