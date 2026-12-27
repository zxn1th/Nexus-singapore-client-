import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectorService } from "@/lib/nexus/connectors/service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string; connectionId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, connectionId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const result = await connectorService.testConnection(connectionId, workspaceId);
    return json({ result });
  } catch (error) {
    return failure(error);
  }
}
