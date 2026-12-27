import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectionService } from "@/lib/ai/connection.service";

export const runtime = "nodejs";

export async function DELETE(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    await connectionService.deleteConnection(connectionId, workspaceId);
    return json({ success: true, deletedId: connectionId });
  } catch (error) {
    return failure(error);
  }
}
