import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requestAgentAccess } from "@/lib/workspaces/agent.service";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string; agentId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId, agentId } = await props.params;
    const body = await readJson<{ message?: string }>(request).catch(() => ({ message: undefined }));
    const result = await requestAgentAccess(
      workspaceId,
      agentId,
      user.id,
      body.message
    );
    return json({ request: result }, 201);
  } catch (error) {
    return failure(error);
  }
}
