import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { archiveWorkspace } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const workspace = await archiveWorkspace(user.id, workspaceId);
    return json({ workspace });
  } catch (error) {
    return failure(error);
  }
}
