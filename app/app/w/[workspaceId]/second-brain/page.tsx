import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { secondBrainStore } from "@/lib/nexus/second-brain/store";
import WorkspaceSecondBrainClient from "./WorkspaceSecondBrainClient";

export default async function WorkspaceSecondBrainPage(
  props: { params: Promise<{ workspaceId: string }>; searchParams?: Promise<{ tab?: string | string[] }> }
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

  const initialDocuments = secondBrainStore.listDocuments(workspaceId);
  const tab = (await props.searchParams)?.tab;

  return (
    <WorkspaceSecondBrainClient
      workspace={workspace}
      initialDocuments={initialDocuments}
      currentUserId={user.id}
      initialTab={typeof tab === "string" ? tab : undefined}
    />
  );
}
