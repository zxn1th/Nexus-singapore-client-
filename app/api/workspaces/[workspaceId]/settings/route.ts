import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { updateWorkspaceSettings } from "@/lib/workspaces/workspace.service";
import type { UpdateWorkspaceSettingsInput } from "@/lib/workspaces/types";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = await readJson<UpdateWorkspaceSettingsInput>(request);
    const workspace = await updateWorkspaceSettings(user.id, workspaceId, body);
    return json({ workspace });
  } catch (error) {
    return failure(error);
  }
}
