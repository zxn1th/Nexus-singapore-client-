import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { finderAccess } from "@/lib/nexus/product-finder/service";
import ProductFinderClient from "./ProductFinderClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Product Finder: a test feature, on for the NEXUS Owner only. Everyone else gets "not found". */
export default async function ProductFinderPage(props: { params: Promise<{ workspaceId: string }> }) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }
  const access = await finderAccess(user);
  if (!access.canSwitch) notFound();
  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) redirect("/app");
  return <ProductFinderClient workspace={workspace} initialOn={access.allowed} />;
}
