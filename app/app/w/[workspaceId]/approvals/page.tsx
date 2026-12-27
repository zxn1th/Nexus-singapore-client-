import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import WorkspaceApprovalsClient from "./WorkspaceApprovalsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceApprovalsPage(props: { params: Promise<{ workspaceId: string }> }) {
  const user = await requireUser();
  const { workspaceId } = await props.params;

  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) redirect("/app");

  return <WorkspaceApprovalsClient workspace={workspace} />;
}
