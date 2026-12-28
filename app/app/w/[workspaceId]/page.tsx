import { isExecutionLabEnabled } from "@/lib/nexus/execution-lab/feature-gate";
import {redirect} from "next/navigation";
import {enabledWorkspaces} from "@/lib/nexus/immigration/policy";
import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById, getUserWorkspacesForRender } from "@/lib/workspaces/workspace.service";
import { WorkspaceAccessError } from "@/lib/workspaces/authorization";
import NexusApp from "@/components/nexus/NexusApp";
import SubscriptionGateLockedScreen from "@/components/nexus/SubscriptionGateLockedScreen";
import Link from "next/link";
import { Archive, ArrowLeft, ShieldAlert } from "lucide-react";
import RestoreWorkspaceButton from "./RestoreWorkspaceButton";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspacePage(props: {
  params: Promise<{ workspaceId: string }>;
}) {
  const user = await requireUser();
  if (!user.hasActiveSubscription) {
    return <SubscriptionGateLockedScreen user={user} />;
  }
  const { workspaceId } = await props.params;

  let workspace;
  try {
    workspace = await getWorkspaceById(user.id, workspaceId);
  } catch (error) {
    if (error instanceof WorkspaceAccessError) {
      return (
        <main className="nexus-app" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh" }}>
          <div className="auth-surface auth-surface-enhanced glass" style={{ width: "420px", textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: "16px", color: "#fca5a5" }}>
              <ShieldAlert size={36} />
            </div>
            <p className="eyebrow">ACCESS RESTRICTED</p>
            <h1 style={{ fontSize: "20px", margin: "8px 0 12px" }}>Access Denied</h1>
            <p className="body-copy" style={{ color: "#a494ba", fontSize: "13px", marginBottom: "20px" }}>
              {error.message}
            </p>
            <Link href="/app" className="control primary" style={{ display: "inline-block", textDecoration: "none" }}>
              Return to NEXUS
            </Link>
          </div>
        </main>
      );
    }
    throw error;
  }

  // If workspace is ARCHIVED: show controlled state (Rule 75)
  if (workspace.status === "ARCHIVED") {
    const isOwner = workspace.role === "OWNER";
    return (
      <main className="nexus-app" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh" }}>
        <div className="auth-surface auth-surface-enhanced glass" style={{ width: "460px", textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "16px", color: "#dfb271" }}>
            <Archive size={36} />
          </div>
          <p className="eyebrow">WORKSPACE RESTRICTED</p>
          <h1 style={{ fontSize: "22px", margin: "8px 0 12px" }}>{workspace.name}</h1>
          <p className="body-copy" style={{ color: "#a494ba", fontSize: "13px", marginBottom: "20px" }}>
            This workspace was archived{workspace.archivedAt ? ` on ${new Date(workspace.archivedAt).toLocaleDateString()}` : ""}. Direct operations and active neural executions are suspended.
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
            <Link href="/app" className="control secondary" style={{ display: "inline-flex", alignItems: "center", gap: "6px", textDecoration: "none" }}>
              <ArrowLeft size={14} />
              Return to Active Workspaces
            </Link>
            {isOwner && (
              <RestoreWorkspaceButton workspaceId={workspace.id} />
            )}
          </div>
        </div>
      </main>
    );
  }

  const immigrationIds = await enabledWorkspaces(user.id);
  if (immigrationIds.includes(workspaceId)) redirect("/app/w/"+encodeURIComponent(workspaceId)+"/immigration");
  const allWorkspaces = await getUserWorkspacesForRender(user.id);

  return (
    <NexusApp
      labEnabled={isExecutionLabEnabled()}
      immigrationIds={immigrationIds}
      initialWorkspaceId={workspace.id}
      initialWorkspaces={allWorkspaces}
    />
  );
}
