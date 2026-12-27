import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { verifyPassword } from "@/lib/auth/password";
import { recordFailure, recordSuccess, secondsUntilAllowed } from "@/lib/auth/login-throttle";
import { prisma } from "@/lib/prisma";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { AppLinkError, appLinkStatus, confirmAppPairing, startAppPairing, unpairApp } from "@/lib/nexus/app-chat/chat";
import { appChatDeps } from "@/lib/nexus/telegram-chat/chat";

export const runtime = "nodejs";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), password: z.string().min(1).max(200) }),
  z.object({ action: z.literal("confirm"), allow: z.boolean() }),
  z.object({ action: z.literal("unpair") }),
]);

/** Pairing a phone gives it a way into NEXUS, so the signed-in owner types the PC password again. */
async function requirePassword(userId: string, password: string) {
  const throttleKey = `app-pair:${userId}`;
  const wait = secondsUntilAllowed(throttleKey);
  if (wait > 0) throw new AppLinkError(`Too many wrong passwords. Try again in ${wait} seconds.`, 429);
  const user = (await (prisma.user as any).findUnique({ where: { id: userId }, select: { passwordHash: true } })) as { passwordHash?: string | null } | null;
  if (!user?.passwordHash) throw new AppLinkError("Set a NEXUS password on this PC first, then pair your phone.", 400);
  if (!verifyPassword(password, user.passwordHash)) {
    recordFailure(throttleKey);
    throw new AppLinkError("That password is not right.", 403);
  }
  recordSuccess(throttleKey);
}

/** Where the phone pairing stands for this workspace. Owner only. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    return json(await appLinkStatus(appChatDeps(), workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/** start (with the PC password): a new code. confirm: allow or refuse the waiting phone. unpair. Owner only. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER"]);
    const body = Body.parse(await readJson(request));
    if (body.action === "start") {
      await requirePassword(user.id, body.password);
      return json({ ...(await startAppPairing(appChatDeps(), workspaceId, user.id)), state: "code" });
    }
    if (body.action === "confirm") return json(await confirmAppPairing(appChatDeps(), workspaceId, user.id, body.allow));
    return json(await unpairApp(appChatDeps(), workspaceId));
  } catch (error) {
    return failure(error);
  }
}
