import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getUserWorkspaces } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";

export default async function GlobalIntegrationsAliasPage() {
  const user = await requireUser();
  const workspaces = await getUserWorkspaces(user.id);
  const targetId = workspaces.find((w: any) => w.type === "PERSONAL")?.id || workspaces[0]?.id;

  if (targetId) {
    redirect(`/app/w/${targetId}/connections`);
  } else {
    redirect("/app");
  }
}
