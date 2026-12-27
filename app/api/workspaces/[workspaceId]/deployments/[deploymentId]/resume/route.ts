import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { resumeDeployment } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string; deploymentId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, deploymentId } = await props.params;
    const deployment = await resumeDeployment(workspaceId, deploymentId, user.id);
    return json({ deployment });
  } catch (error) {
    return failure(error);
  }
}
