import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import RealEstateClient from "@/components/nexus/real-estate/RealEstateClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Real Estate Automator (Property Agent Pack). The page itself says so when the pack is off. */
export default async function RealEstatePage(props: { params: Promise<{ workspaceId: string }> }) {
  const user = await requireUser();
  const { workspaceId } = await props.params;

  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) redirect("/app");

  return <RealEstateClient workspace={workspace} />;
}
