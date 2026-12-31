import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { getWorkspaceWorkforce } from "@/lib/workspaces/agent.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import WorkspaceWorkforceClient from "./WorkspaceWorkforceClient";

export default async function WorkspaceWorkforcePage(
  props: {
    params: Promise<{ workspaceId: string }>;
    searchParams: Promise<{ deploymentId?: string | string[] }>;
  }
) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  const { deploymentId } = await props.searchParams;

  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) {
    redirect("/app");
  }

  const deployments = await getWorkspaceWorkforce(workspaceId, user.id, undefined, true);

  const selected = deployments.find(agent => agent.id === deploymentId);
  return (
    <WorkspaceWorkforceClient
      key={selected?.id ?? workspace.id}
      initialDeploymentId={selected?.id}
      workspace={workspace}
      initialDeployments={deployments}
      currentUserId={user.id}
    />
  );
}
