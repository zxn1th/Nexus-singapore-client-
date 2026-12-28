import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectionService } from "@/lib/ai/connection.service";
import type { LLMProviderType } from "@prisma/client";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = await readJson<{
      connectionId?: string;
      providerType?: LLMProviderType;
      apiKey?: string;
      baseUrl?: string;
      defaultModel?: string;
    }>(request);

    let testTarget: Parameters<typeof connectionService.testConnection>[1];
    if (body.connectionId) {
      testTarget = body.connectionId;
    } else if (body.providerType) {
      testTarget = {
        providerType: body.providerType,
        apiKey: body.apiKey,
        baseUrl: body.baseUrl,
        defaultModel: body.defaultModel,
      };
    } else {
      throw new Error("Must provide connectionId or providerType to test connection.");
    }

    const result = await connectionService.testConnection(workspaceId, testTarget);
    return json({ result });
  } catch (error) {
    return failure(error);
  }
}
