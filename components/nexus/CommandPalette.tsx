"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Fingerprint, Layers3, Network, Plus, Search, Settings, ShieldCheck, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import { IconControl, useFocusLayer } from "./Primitives";

export default function CommandPalette() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const close = () => useNexus.setState({ paletteOpen: false });
  const ref = useFocusLayer(true, close);
  const enter = useNexus(s => s.enterWorkspace);
  const select = useNexus(s => s.selectNode);
  const open = useNexus(s => s.openPanel);
  const workspaceId = useNexus(s => s.workspaceId);
  const setCreateOpen = useNexus(s => s.setCreateWorkspaceOpen);
  const realWorkspaces = useNexus(s => s.workspaces);
  const realWorkforce = useNexus(s => s.workforce);
  const activeWorkspaces = realWorkspaces.filter(w => w.status === "ACTIVE");

  const actions = [
    {
      label: "All workspaces",
      hint: "Owner overview",
      icon: Network,
      run: () => {
        if (enter(null)) router.push("/app?all=1");
      },
    },
    {
      label: "Create Business Workspace",
      hint: "New enterprise boundary",
      icon: Plus,
      run: () => {
        setCreateOpen(true);
      },
    },
    ...activeWorkspaces.map(w => ({
      label: `Open ${w.name}`,
      hint: w.type === "PERSONAL" ? "Personal workspace" : "Business workspace",
      icon: Fingerprint,
      run: () => {
        if (enter(w.id)) router.push(`/app/w/${encodeURIComponent(w.id)}`);
      },
    })),
    ...(workspaceId ? [
      { label: "Chat", hint: "Talk to NEXUS", icon: Bot, run: () => router.push(`/app/w/${workspaceId}/chat`) },
      { label: "Files", hint: "Search your Second Brain", icon: Layers3, run: () => router.push(`/app/w/${workspaceId}/second-brain`) },
      { label: "Apps", hint: "Manage app connections", icon: Network, run: () => router.push(`/app/w/${workspaceId}/connections`) },
      { label: "Approvals", hint: "Review actions awaiting your permission", icon: ShieldCheck, run: () => router.push(`/app/w/${workspaceId}/approvals`) },
      {
        label: "AI Workforce",
        hint: "Manage deployed agents in this workspace",
        icon: Bot,
        run: () => {
          router.push(`/app/w/${workspaceId}/workforce`);
        },
      },
      {
        label: "Agent Catalogue",
        hint: "Request quote or deploy specialist agents",
        icon: Sparkles,
        run: () => {
          router.push(`/app/w/${workspaceId}/workforce/catalogue`);
        },
      },
      {
        label: "Workspace Settings",
        hint: "Regional, security & name settings",
        icon: Settings,
        run: () => {
          router.push(`/app/w/${workspaceId}/settings`);
        },
      },
    ] : []),
    { label: "Preferences", hint: "Motion, quality and profile", icon: SlidersHorizontal, run: () => open("settings") },
    { label: "Open workforce panel", hint: "Inspect current workspace agents", icon: Layers3, run: () => open("workforce") },
    ...realWorkforce.map(a => ({
      label: a.displayName || a.name,
      hint: `${a.role} · ${a.status === "PAUSED" ? "Paused" : "Deployed"}`,
      icon: Bot,
      run: () => {
        select(a.id);
      },
    })),
  ].filter(item => `${item.label} ${item.hint}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="palette-overlay" onClick={close}>
      <div
        ref={ref}
        className="command-palette glass"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".palette-option"));
            if (!buttons.length) return;
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next = e.key === "ArrowDown" ? index + 1 : (index < 0 ? buttons.length - 1 : index - 1);
            buttons[(next + buttons.length) % buttons.length]?.focus();
          }
          if (e.key === "Enter" && e.target instanceof HTMLInputElement && actions[0]) {
            actions[0].run();
            close();
          }
        }}
      >
        <div className="palette-search">
          <Search size={18} />
          <input
            aria-label="Search workspaces, agents and actions"
            placeholder="Where would you like to go?"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <IconControl label="Close command palette" onClick={close}>
            <X size={16} />
          </IconControl>
        </div>
        <div className="palette-results nexus-scrollbar">
          {actions.length ? (
            actions.map(a => (
              <button
                key={a.label}
                className="palette-option"
                onClick={() => {
                  a.run();
                  close();
                }}
              >
                <a.icon size={17} />
                <span>
                  {a.label}
                  <small>{a.hint}</small>
                </span>
              </button>
            ))
          ) : (
            <p className="empty-copy">No matching actions. Try an agent or workspace name.</p>
          )}
        </div>
        <div className="palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> to navigate</span>
          <span><kbd>esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
}
