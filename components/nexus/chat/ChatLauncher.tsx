"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import NexusChat from "./NexusChat";
import { OPEN_CHAT_EVENT } from "@/lib/nexus/chat-events";

/** A chat button on every workspace page that opens "Chat with NEXUS" in a side panel. */
export default function ChatLauncher({ fallbackWorkspaceId }: { fallbackWorkspaceId?: string }) {
  const pathname = usePathname() || "";
  const match = /^\/app\/w\/([^/]+)(\/.*)?$/.exec(pathname);
  // The home screen (/app) shows the personal workspace without it in the address.
  const workspaceId = match?.[1] ?? (/^\/app\/?$/.test(pathname) ? fallbackWorkspaceId : undefined);
  const onChatPage = /\/chat\/?$/.test(pathname);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_CHAT_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_CHAT_EVENT, onOpen);
    };
  }, []);

  if (!workspaceId || onChatPage || /^\/app\/w\/[^/]+\/immigration(?:\/|$)/.test(pathname)) return null;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Chat with NEXUS"
          title="Chat with NEXUS"
          style={{
            position: "fixed",
            right: "22px",
            bottom: "22px",
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "11px 16px",
            borderRadius: "999px",
            border: "1px solid rgba(78,205,196,0.5)",
            background: "linear-gradient(135deg, #0f766e, #134e4a)",
            color: "#f0fdfa",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer",
            boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
          }}
        >
          <MessageCircle size={16} /> Chat
        </button>
      )}
      {open && (
        <aside
          aria-label="Chat with NEXUS"
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            bottom: 0,
            width: "min(440px, 100vw)",
            zIndex: 60,
            borderLeft: "1px solid rgba(255,255,255,0.1)",
            boxShadow: "-12px 0 40px rgba(0,0,0,0.5)",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <NexusChat key={workspaceId} workspaceId={workspaceId} compact onClose={() => setOpen(false)} />
        </aside>
      )}
    </>
  );
}
