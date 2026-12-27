import {redirect} from "next/navigation";
import {enabledWorkspaces} from "@/lib/nexus/immigration/policy";
import { requireUser } from "@/lib/auth/server";
import { getUserWorkspaces } from "@/lib/workspaces/workspace.service";
import NexusApp from "@/components/nexus/NexusApp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function App({searchParams}:{searchParams:Promise<{all?:string}>}) {
  const user = await requireUser();
  const workspaces = await getUserWorkspaces(user.id);
  const immigrationIds = user.hasActiveSubscription ? await enabledWorkspaces(user.id) : [];
  const directory = (await searchParams).all === "1";
  if (!directory && immigrationIds.length === 1 &&
      workspaces.filter(w => w.type === "BUSINESS" && w.status === "ACTIVE").length === 1)
    redirect("/app/w/"+encodeURIComponent(immigrationIds[0])+"/immigration");
  const defaultWorkspaceId =
    workspaces.find((w) => w.type === "PERSONAL")?.id || workspaces[0]?.id || null;
  return (
    <NexusApp
      immigrationIds={immigrationIds}
      initialWorkspaces={workspaces}
      directory={directory}
      initialWorkspaceId={directory ? null : defaultWorkspaceId}
    />
  );
}

