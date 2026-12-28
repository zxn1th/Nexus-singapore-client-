import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { deploymentInput } from "@/lib/workspaces/agent-settings";
import { deployAgent } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string; agentId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, agentId } = await props.params;
    const body = deploymentInput.parse(await readJson(request));
    const deployment = await deployAgent(
      workspaceId,
      agentId,
      user.id,
      body.configuration,
      body.displayName ?? undefined
    );
    return json({ deployment }, 201);
  } catch (error) {
    return failure(error);
  }
}
