import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { googleSettings, updateGoogleSettings } from "@/lib/auth/google-oauth-settings";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";

export const runtime = "nodejs";

type Context = { params: Promise<{ workspaceId: string }> };

export async function GET(_request: Request, props: Context) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const { member } = await requireWorkspaceAccess(user.id, workspaceId);
    return json(googleSettings(user.isAdmin === true && ["OWNER", "ADMIN"].includes(member.role)));
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, props: Context) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    return json(await updateGoogleSettings(user.id, await readJson(request)));
  } catch (error) {
    return failure(error);
  }
}
