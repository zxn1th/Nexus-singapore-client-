import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectBot, findChat, phoneStatus } from "@/lib/nexus/telegram-setup";

export const runtime = "nodejs";

const Body = z.union([z.object({ token: z.string().min(1).max(200) }), z.object({ findChat: z.literal(true) })]);

/** Where the "Get NEXUS on your phone" helper is up to, with its QR codes. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    return json(await phoneStatus(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/** Saves the pasted bot code ({token}) or looks for the "hi" the person sent ({findChat}). */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));
    if ("token" in body) return json({ status: await connectBot(workspaceId, user.id, body.token) });
    return json(await findChat(workspaceId, user.id));
  } catch (error) {
    return failure(error);
  }
}
