import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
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
    const body = ((await readJson<{
      configuration?: Record<string, unknown>;
      displayName?: string;
    }>(request).catch(() => ({}))) || {}) as {
      configuration?: Record<string, unknown>;
      displayName?: string;
    };
    const deployment = await deployAgent(
      workspaceId,
      agentId,
      user.id,
      body.configuration,
      body.displayName
    );
    return json({ deployment }, 201);
  } catch (error) {
    return failure(error);
  }
}
