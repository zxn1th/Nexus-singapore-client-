import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { workBoard } from "@/lib/nexus/customer-work/service";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import CustomerWork from "./CustomerWork";

export default async function Customers({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const user = await requireUser();
  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace || workspace.type !== "BUSINESS" || !["OWNER", "ADMIN"].includes(workspace.role) ||
      workspace.status !== "ACTIVE") redirect("/app");
  const board = await workBoard({ userId: user.id, workspaceId });
  return <div className="workspace-subpage-layout">
    <WorkspaceSubpageHeader workspace={workspace} activeTab="customers" />
    <CustomerWork key={workspaceId} workspaceId={workspaceId} initial={board} />
  </div>;
}
