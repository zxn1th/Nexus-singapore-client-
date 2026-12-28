import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { connectionService } from "@/lib/ai/connection.service";
import { canConnectAi } from "@/lib/ai/setup-guide";
import { resolveTourAi } from "@/lib/ai/setup-ai.server";
import { countDone } from "@/lib/ai/setup-tour";
import { readSetupProgress } from "@/lib/ai/setup-progress.store";
import SetupGuideClient, { type ConnectedAiSummary } from "./SetupGuideClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceSetupPage(props: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  const { step } = await props.searchParams;

  // Same gate as the other workspace pages (it also checks the subscription).
  let role: string | null = null;
  try {
    const access = await requireWorkspaceAccess(user.id, workspaceId);
    role = access.member.role;
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) {
    redirect("/app");
  }

  // Only names and status leave the server here; keys stay encrypted in the database.
  let connectedAi: ConnectedAiSummary | null = null;
  try {
    const connections = await connectionService.listConnections(workspaceId, user.id);
    const connected =
      connections.find((c) => c.status === "CONNECTED" && c.isDefault) ||
      connections.find((c) => c.status === "CONNECTED");
    if (connected) {
      connectedAi = {
        name: connected.name,
        model: connected.models[0]?.displayName || connected.models[0]?.modelId || null,
      };
    }
  } catch {
    // Only a hint on the first step; the guide works the same without it.
    connectedAi = null;
  }

  const initialProgress = readSetupProgress(workspaceId);
  const resumeTour = step === "resume" && countDone(initialProgress) > 0;
  const initialStep = step === "tour" || resumeTour ? "tour" : "choose";

  // The tour runs on the user's own AI; without one it sends them back to the setup guide.
  let tourAiReady = false;
  if (initialStep === "tour") {
    try {
      tourAiReady = Boolean(await resolveTourAi(workspaceId, user.id));
    } catch (err) {
      console.warn("[NEXUS SETUP] Could not check the AI connection:", (err as Error).message);
      tourAiReady = false;
    }
  }

  return (
    // Keyed by step so following "Start the tour" (same page, ?step=tour) shows the tour step.
    <SetupGuideClient
      key={initialStep}
      workspace={workspace}
      initialStep={initialStep}
      connectedAi={connectedAi}
      canConnect={canConnectAi(role)}
      tourAiReady={tourAiReady}
      initialProgress={initialProgress}
    />
  );
}
