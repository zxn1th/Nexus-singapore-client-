import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { productProfile } from "@/lib/nexus/product-profile";
import { singaporeDate } from "@/lib/nexus/brief/rules";
import TodayClient from "./TodayClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceTodayPage(props: { params: Promise<{ workspaceId: string }> }) {
  const user = await requireUser();
  const { workspaceId } = await props.params;

  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }

  const workspace = await getWorkspaceById(user.id, workspaceId);
  if (!workspace) redirect("/app");

  const due = workspace.type === "BUSINESS" && ["OWNER", "ADMIN"].includes(workspace.role)
    ? await prisma.customerTask.count({ where: { workspaceId, product: productProfile(), completedAt: null, dueOn: { lte: singaporeDate() } } }) : null;
  return <TodayClient workspace={workspace} due={due} />;
}
