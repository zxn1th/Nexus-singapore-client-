import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { getWorkspaceById, updateWorkspace } from "@/lib/workspaces/workspace.service";
import type { UpdateWorkspaceInput } from "@/lib/workspaces/types";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const workspace = await getWorkspaceById(user.id, workspaceId);
    return json({ workspace });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = await readJson<UpdateWorkspaceInput>(request);
    const workspace = await updateWorkspace(user.id, workspaceId, body);
    return json({ workspace });
  } catch (error) {
    return failure(error);
  }
}
