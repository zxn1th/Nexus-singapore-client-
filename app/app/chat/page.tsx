import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { getUserWorkspacesForRender } from "@/lib/workspaces/workspace.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The desktop pop-up opens /app/chat; it goes to the chat of the user's personal workspace. */
export default async function ChatEntryPage() {
  const user = await requireUser();
  const workspaces = await getUserWorkspacesForRender(user.id);
  const target = workspaces.find((w) => w.type === "PERSONAL" && w.status === "ACTIVE") || workspaces.find((w) => w.status === "ACTIVE");
  redirect(target ? `/app/w/${target.id}/chat` : "/app");
}
