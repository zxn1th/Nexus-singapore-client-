import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import ConnectorDocsClient from "./ConnectorDocsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceConnectionDocsPage(props: {
  params: Promise<{ workspaceId: string }>;
}) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  const workspace = await getWorkspaceById(user.id, workspaceId);

  return <ConnectorDocsClient workspace={workspace} />;
}
