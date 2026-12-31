import { oauthService } from "@/lib/nexus/connectors/core/oauth-service";
import { CONNECTOR_DOCS } from "@/lib/nexus/connectors/docs/connector-docs";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import ConnectorDocsClient from "./ConnectorDocsClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceConnectionDocsPage(props: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ connector?: string }>;
}) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  const workspace = await getWorkspaceById(user.id, workspaceId);

  const { connector } = await props.searchParams;
  const callbacks = Object.fromEntries(
    Object.values(CONNECTOR_DOCS)
      .filter(doc => doc.authType === "OAUTH2")
      .map(doc => [doc.key, oauthService.getRedirectUri(doc.key)]),
  );
  return <ConnectorDocsClient callbacks={callbacks} workspace={workspace} initialKey={typeof connector === "string" ? connector : undefined} />;
}
