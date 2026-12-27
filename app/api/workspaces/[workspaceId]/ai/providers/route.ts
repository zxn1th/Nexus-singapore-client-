import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { connectionService } from "@/lib/ai/connection.service";
import type { LLMProviderType } from "@prisma/client";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const connections = await connectionService.listConnections(workspaceId, user.id);
    return json({ connections });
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
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    const body = await readJson<{
      id?: string;
      name: string;
      providerType: LLMProviderType;
      baseUrl?: string;
      apiKey?: string;
      defaultModel?: string;
      isDefault?: boolean;
      priority?: number;
      models?: Array<{
        modelId: string;
        displayName?: string;
        temperature?: number;
        supportsTools?: boolean;
        supportsStreaming?: boolean;
      }>;
    }>(request);

    const saved = await connectionService.saveConnection(workspaceId, user.id, body);
    return json({ connection: saved, success: true });
  } catch (error) {
    return failure(error);
  }
}
