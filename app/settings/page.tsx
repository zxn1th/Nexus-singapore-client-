import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/server";
import { getUserWorkspaces } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function SettingsRedirectPage(props: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const search = await props.searchParams;
  const user = await getCurrentUser();

  if (user && search?.tab === "connectors") {
    const workspaces = await getUserWorkspaces(user.id).catch(() => []);
    if (workspaces.length) {
      redirect(`/app/w/${workspaces[0].id}/connections`);
    }
  }

  redirect("/app/settings");
}
