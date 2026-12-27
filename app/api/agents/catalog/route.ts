import { apiUserWithSubscription, assertOrigin, failure, json } from "@/lib/auth/http";
import { getAgentCatalogueForWorkspace } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    assertOrigin(request);
    const user = await apiUserWithSubscription();
    const url = new URL(request.url);
    const workspaceId = url.searchParams.get("workspaceId");
    if (!workspaceId) {
      return json({ error: "workspaceId query parameter is required" }, 400);
    }
    const catalogue = await getAgentCatalogueForWorkspace(workspaceId, user.id);
    return json({ catalogue });
  } catch (error) {
    return failure(error);
  }
}
