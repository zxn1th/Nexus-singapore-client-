import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { getWorkspaceMembership, requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { PACK_MANAGER_ROLES, listPacks, setPackEnabled } from "@/lib/nexus/packs/packs";

export const runtime = "nodejs";

const Body = z.object({ packKey: z.string().min(1).max(60), enabled: z.boolean() });

async function canManage(userId: string, workspaceId: string): Promise<boolean> {
  const member = await getWorkspaceMembership(userId, workspaceId);
  return Boolean(member && (PACK_MANAGER_ROLES as readonly string[]).includes(member.role));
}

/** Every trade pack, whether it is on here, its jobs when it is on, and whether this user may switch packs. */
export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json({ packs: await listPacks(workspaceId), canManage: await canManage(user.id, workspaceId) });
  } catch (error) {
    return failure(error);
  }
}

/** Switches one pack on or off. Owners, admins and managers (checked in setPackEnabled). */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Body.parse(await readJson(request));
    const packs = await setPackEnabled(workspaceId, user.id, body.packKey, body.enabled);
    return json({ packs, canManage: true });
  } catch (error) {
    return failure(error);
  }
}
