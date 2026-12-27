import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { getStoredSettings, maskApiKey, ClientAISettingsViewModel } from "@/lib/ai/store";
import { getAiConfig } from "@/lib/ai/config";
import WorkspaceAIClient from "./WorkspaceAIClient";

export default async function WorkspaceAIPage(
  props: { params: Promise<{ workspaceId: string }> }
) {
  const user = await requireUser();
  const { workspaceId } = await props.params;

  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) {
    redirect("/app");
  }

  const stored = getStoredSettings(workspaceId);
  const effective = getAiConfig(workspaceId);

  const initialSettings: ClientAISettingsViewModel = {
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

  return (
    <WorkspaceAIClient
      workspace={workspace}
      initialSettings={initialSettings}
      currentUserId={user.id}
    />
  );
}
