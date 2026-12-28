import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import WorkspaceConnectionsClient from "./WorkspaceConnectionsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceConnectionsPage(props: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ connected?: string; oauth_error?: string }>;
}) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  const workspace = await getWorkspaceById(user.id, workspaceId);

  const { connected, oauth_error } = await props.searchParams;
  return <WorkspaceConnectionsClient key={workspace.id} workspace={workspace}
    localDesktop={process.env.NEXUS_DESKTOP === "1"}
    connectedKey={typeof connected === "string" ? connected : undefined}
    oauthError={typeof oauth_error === "string" ? oauth_error : undefined} />;
}
