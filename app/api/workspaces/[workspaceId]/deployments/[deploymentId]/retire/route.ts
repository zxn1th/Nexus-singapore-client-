import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { retireDeployment } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, deploymentId } = await props.params;
    await retireDeployment(workspaceId, deploymentId, user.id);
    return json({ success: true });
  } catch (error) {
    return failure(error);
  }
}
