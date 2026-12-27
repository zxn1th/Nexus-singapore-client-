import { apiUser, assertOrigin, failure, json } from "@/lib/auth/http";
import { getWorkspaceWorkforce, ensureDefaultStarterWorkforce } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const deployments = await getWorkspaceWorkforce(workspaceId, user.id, undefined, true);
    return json({ deployments });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const deployments = await ensureDefaultStarterWorkforce(workspaceId, user.id);
    return json({ deployments });
  } catch (error) {
    return failure(error);
  }
}
