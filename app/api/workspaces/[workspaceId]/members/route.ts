import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { getWorkspaceMembers } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const members = await getWorkspaceMembers(user.id, workspaceId);
    return json({ members });
  } catch (error) {
    return failure(error);
  }
}
