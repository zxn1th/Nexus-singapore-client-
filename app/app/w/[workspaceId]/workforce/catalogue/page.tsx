import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { getAgentCatalogueForWorkspace } from "@/lib/workspaces/agent.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import AgentCatalogueClient from "./AgentCatalogueClient";

export default async function AgentCataloguePage(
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

  const catalogue = await getAgentCatalogueForWorkspace(workspaceId, user.id);

  return (
    <AgentCatalogueClient
      workspace={workspace}
      initialCatalogue={catalogue}
      currentUserId={user.id}
    />
  );
}
