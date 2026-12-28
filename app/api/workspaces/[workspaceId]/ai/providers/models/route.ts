import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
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
    await requireWorkspaceAccess(user.id, workspaceId);

    const body = await readJson<{
      connectionId?: string;
      providerType?: LLMProviderType;
      apiKey?: string;
      baseUrl?: string;
    }>(request);

    let target: Parameters<typeof connectionService.listModelsForConnection>[1];
    if (body.connectionId) {
      target = body.connectionId;
    } else if (body.providerType) {
      target = {
        providerType: body.providerType,
        apiKey: body.apiKey,
        baseUrl: body.baseUrl,
      };
    } else {
      throw new Error("Must provide connectionId or providerType to list models.");
    }

    const models = await connectionService.listModelsForConnection(workspaceId, target);
    return json({ models });
  } catch (error) {
    return failure(error);
  }
}
