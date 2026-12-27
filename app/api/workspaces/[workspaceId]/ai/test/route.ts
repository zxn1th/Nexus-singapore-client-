import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { testAIConnection, saveStoredSettings, getStoredSettings } from "@/lib/ai/store";
import { getAiConfig } from "@/lib/ai/config";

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
      provider?: "auto" | "gemini" | "openai" | "deterministic";
      model?: string;
      apiKey?: string;
      baseUrl?: string;
      timeoutMs?: number;
    }>(request);

    const stored = getStoredSettings(workspaceId);
    const effective = getAiConfig(workspaceId);

    // If an apiKey is explicitly supplied in request, test with that. Otherwise use stored or env key.
    const keyToTest = body.apiKey !== undefined && body.apiKey.trim().length > 0
      ? body.apiKey.trim()
      : effective.apiKey;

    const result = await testAIConnection({
      provider: body.provider || stored?.provider || "auto",
      model: body.model || stored?.model || effective.model,
      apiKey: keyToTest,
      baseUrl: body.baseUrl || stored?.baseUrl || effective.baseUrl,
      timeoutMs: body.timeoutMs || 25000,
    });

    // Record last test status in stored settings
    saveStoredSettings(workspaceId, {
      lastTestStatus: result.success ? "SUCCESS" : "FAILED",
      lastTestLatencyMs: result.latencyMs,
      lastTestMessage: result.success ? result.reply : result.error,
    });

    return json(result);
  } catch (error) {
    return failure(error);
  }
}
