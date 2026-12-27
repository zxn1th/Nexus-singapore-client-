import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { getAgentCatalogueForWorkspace } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const catalogue = await getAgentCatalogueForWorkspace(workspaceId, user.id);
    return json({ catalogue });
  } catch (error) {
    return failure(error);
  }
}
