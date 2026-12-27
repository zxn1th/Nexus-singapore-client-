import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import NexusChat from "@/components/nexus/chat/NexusChat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Full-window chat. The desktop pop-up (Ctrl+Shift+Space) opens this page. */
export default async function WorkspaceChatPage(props: { params: Promise<{ workspaceId: string }> }) {
  const user = await requireUser();
  const { workspaceId } = await props.params;
  try {
    await requireWorkspaceAccess(user.id, workspaceId);
  } catch {
    redirect("/app");
  }
  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <NexusChat workspaceId={workspaceId} />
    </div>
  );
}
