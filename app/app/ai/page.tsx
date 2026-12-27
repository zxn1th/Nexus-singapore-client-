import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getUserWorkspaces } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function GlobalAIRedirect() {
  const user = await requireUser();
  const workspaces = await getUserWorkspaces(user.id);
  
  const target = workspaces.find(w => w.type === "PERSONAL") || workspaces[0];
  if (target) {
    redirect(`/app/w/${target.id}/ai`);
  }
  redirect("/app");
}
