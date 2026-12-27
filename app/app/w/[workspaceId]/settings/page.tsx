import { requireUser } from "@/lib/auth/server";
import { getWorkspaceById } from "@/lib/workspaces/workspace.service";
import { WorkspaceAccessError } from "@/lib/workspaces/authorization";
import WorkspaceSettingsClient from "./WorkspaceSettingsClient";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function WorkspaceSettingsPage(props: {
  params: Promise<{ workspaceId: string }>;
}) {
  const user = await requireUser();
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

  return (
    <main className="nexus-app" style={{ minHeight: "100vh", overflowY: "auto", background: "radial-gradient(circle at 50% 10%, #151329 0%, #06070b 80%)" }}>
      {process.env.NEXUS_IMMIGRATION === "on" && workspace.type === "BUSINESS" && workspace.status === "ACTIVE" && ["OWNER","ADMIN"].includes(workspace.role) &&
        <Link className="control" href={"/app/w/"+encodeURIComponent(workspaceId)+"/immigration?view=settings"}>Immigration case settings</Link>}
      <WorkspaceSettingsClient workspace={workspace} />
    </main>
  );
}
