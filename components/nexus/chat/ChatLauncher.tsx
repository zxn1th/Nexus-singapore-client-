"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { OPEN_CHAT_EVENT } from "@/lib/nexus/chat-events";

const NexusChat = dynamic(() => import("./NexusChat"), {
  loading: () => <p className="nexus-chat-loading" role="status">Loading chat…</p>,
});

export default function ChatLauncher({ fallbackWorkspaceId }: { fallbackWorkspaceId?: string }) {
  const pathname = usePathname() || "";
  const searchParams = useSearchParams();
  const match = /^\/app\/w\/([^/]+)(\/.*)?$/.exec(pathname);
  const onWorkspaceHome = /^\/app\/?$/.test(pathname) && searchParams.get("all") !== "1";
  const workspaceId = match?.[1] ?? (onWorkspaceHome ? fallbackWorkspaceId : undefined);
  if (!workspaceId || /^\/(chat|immigration)(?:\/|$)/.test(match?.[2] ?? "")) return null;
  return <WorkspaceChatDrawer key={pathname} workspaceId={workspaceId} />;
}

function WorkspaceChatDrawer({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const openChat = () => setOpen(true);
    window.addEventListener(OPEN_CHAT_EVENT, openChat);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, openChat);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    const launcher = launcherRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => {
      dialog.close();
      launcher?.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        className="nexus-chat-launcher"
        onClick={() => setOpen(true)}
        aria-label="Chat with NEXUS"
        aria-haspopup="dialog"
        title="Chat with NEXUS"
      >
        <MessageCircle size={17} aria-hidden="true" /> Chat
      </button>
      {open && (
        <dialog
          ref={dialogRef}
          className="nexus-chat-dialog"
          aria-label="Chat with NEXUS"
          onCancel={(event) => {
            event.preventDefault();
            setOpen(false);
          }}
        >
          <button className="nexus-chat-dismiss" type="button" aria-label="Close chat" onClick={() => setOpen(false)}>
            <X size={18} />
          </button>
          <NexusChat workspaceId={workspaceId} compact />
        </dialog>
      )}
    </>
  );
}
