import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/server";
import { AuthProvider } from "@/components/auth/AuthProvider";
import ChatLauncher from "@/components/nexus/chat/ChatLauncher";
import { getUserWorkspacesForRender } from "@/lib/workspaces/workspace.service";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // The home screen (/app) has no workspace in its address, so the chat button falls back to this one.
  const workspaces = await getUserWorkspacesForRender(user.id);
  const fallbackWorkspaceId =
    workspaces.find((w) => w.type === "PERSONAL" && w.status === "ACTIVE")?.id ||
    workspaces.find((w) => w.status === "ACTIVE")?.id;
  return (
    <AuthProvider initialUser={user}>
      {children}
      <ChatLauncher fallbackWorkspaceId={fallbackWorkspaceId} />
    </AuthProvider>
  );
}
