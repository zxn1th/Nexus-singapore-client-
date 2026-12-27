import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { getStoredSettings, saveStoredSettings, resetStoredSettings, maskApiKey, ClientAISettingsViewModel } from "@/lib/ai/store";
import { getAiConfig } from "@/lib/ai/config";
import { resetAIProvider } from "@/lib/ai/registry";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);

    const stored = getStoredSettings(workspaceId);
    const effective = getAiConfig(workspaceId);

    const result: ClientAISettingsViewModel = {
      provider: stored?.provider || "auto",
      model: stored?.model || effective.model,
      hasKey: !!effective.apiKey,
      maskedKey: maskApiKey(effective.apiKey),
      baseUrl: stored?.baseUrl || effective.baseUrl || "",
      temperature: stored?.temperature ?? 0.2,
      timeoutMs: stored?.timeoutMs ?? effective.timeoutMs,
      effectiveProvider: effective.provider,
      effectiveModel: effective.model,
      isDeterministic: effective.provider === "deterministic",
      updatedAt: stored?.updatedAt,
      lastTestStatus: stored?.lastTestStatus,
      lastTestLatencyMs: stored?.lastTestLatencyMs,
      lastTestMessage: stored?.lastTestMessage,
    };

    return json({ settings: result });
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
      provider?: "auto" | "gemini" | "openai" | "deterministic";
      model?: string;
      apiKey?: string;
      baseUrl?: string;
      temperature?: number;
      timeoutMs?: number;
    }>(request);

    const updated = saveStoredSettings(workspaceId, {
      provider: body.provider,
      model: body.model,
      apiKey: body.apiKey,
      baseUrl: body.baseUrl,
      temperature: body.temperature,
      timeoutMs: body.timeoutMs,
    });

    // Invalidate provider cache for this workspace
    resetAIProvider(workspaceId);

    const effective = getAiConfig(workspaceId);

    const result: ClientAISettingsViewModel = {
      provider: updated.provider,
      model: updated.model,
      hasKey: !!effective.apiKey,
      maskedKey: maskApiKey(effective.apiKey),
      baseUrl: updated.baseUrl || "",
      temperature: updated.temperature ?? 0.2,
      timeoutMs: updated.timeoutMs ?? effective.timeoutMs,
      effectiveProvider: effective.provider,
      effectiveModel: effective.model,
      isDeterministic: effective.provider === "deterministic",
      updatedAt: updated.updatedAt,
      lastTestStatus: updated.lastTestStatus,
      lastTestLatencyMs: updated.lastTestLatencyMs,
      lastTestMessage: updated.lastTestMessage,
    };

    return json({ settings: result, success: true });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(
  request: Request,
  props: { params: Promise<{ workspaceId: string }> }
) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);

    resetStoredSettings(workspaceId);
    resetAIProvider(workspaceId);

    const effective = getAiConfig(workspaceId);

    return json({
      success: true,
      message: "Workspace AI settings reset to system environment defaults.",
      settings: {
        provider: "auto",
        model: effective.model,
        hasKey: !!effective.apiKey,
        maskedKey: maskApiKey(effective.apiKey),
        baseUrl: effective.baseUrl || "",
        temperature: 0.2,
        timeoutMs: effective.timeoutMs,
        effectiveProvider: effective.provider,
        effectiveModel: effective.model,
        isDeterministic: effective.provider === "deterministic",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
