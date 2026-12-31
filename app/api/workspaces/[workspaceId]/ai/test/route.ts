import { settingsInput } from "@/lib/ai/settings-input";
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

    const body = settingsInput.parse(await readJson(request));

    const stored = getStoredSettings(workspaceId);
    const effective = getAiConfig(workspaceId);

    const baseUrl = body.baseUrl ?? effective.baseUrl;
    const provider = body.provider || stored?.provider || effective.provider;
    if (!body.apiKey && ((baseUrl || "") !== (effective.baseUrl || "") ||
        (provider !== "auto" && provider !== effective.provider))) {
      return json({ error: "Enter a new key to test a different provider or endpoint." }, 400);
    }
    const result = await testAIConnection({
      provider,
      model: body.model || effective.model,
      apiKey: body.apiKey || effective.apiKey,
      baseUrl,
      timeoutMs: body.timeoutMs || 25000,
    });

    // An unsaved candidate must never change the status or configuration of the saved model.
    if (stored && !body.apiKey && (!body.model || body.model === effective.model) &&
        getStoredSettings(workspaceId)?.updatedAt === stored.updatedAt) {
      saveStoredSettings(workspaceId, {
        lastTestStatus: result.success ? "SUCCESS" : "FAILED",
        lastTestLatencyMs: result.latencyMs,
        lastTestMessage: result.success ? result.reply : result.error,
      });
    }

    return json(result);
  } catch (error) {
    return failure(error);
  }
}
