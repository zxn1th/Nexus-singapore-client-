import { redirect } from "next/navigation";

export const runtime = "nodejs";

export default async function WorkspaceIntegrationsAliasPage(props: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await props.params;
  redirect(`/app/w/${workspaceId}/connections`);
}
