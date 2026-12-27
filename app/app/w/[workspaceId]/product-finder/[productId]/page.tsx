import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { finderAccess } from "@/lib/nexus/product-finder/service";
import ProductDetailClient from "./ProductDetailClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ProductFinderDetailPage(props: { params: Promise<{ workspaceId: string; productId: string }> }) {
  const user = await requireUser();
  const { workspaceId, productId } = await props.params;
  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }
  const access = await finderAccess(user);
  if (!access.allowed) notFound();
  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) redirect("/app");
  return <ProductDetailClient workspace={workspace} productId={productId} />;
}
