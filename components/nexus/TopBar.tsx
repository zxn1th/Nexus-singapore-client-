"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Bell, Bot, Brain, ChevronDown, Clock, Cpu, Network, Plug, Plus, Rocket, Search, Settings, ShieldCheck, Sparkles } from "lucide-react";
import HelpButton from "./HelpButton";
import { WELCOME_EVENT } from "@/lib/nexus/welcome";
import { useNexus } from "@/lib/nexus/store";
import { IconControl, NexusMark } from "./Primitives";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";

export default function TopBar({ immigrationIds = [] }: { immigrationIds?: string[] }) {
  const router = useRouter();
  const { user } = useAuth();
  const workspaceId = useNexus(s => s.workspaceId);
  const menu = useNexus(s => s.workspaceMenuOpen);
  const enter = useNexus(s => s.enterWorkspace);
  const open = useNexus(s => s.openPanel);

  const [trialTimeLeft, setTrialTimeLeft] = useState<string>("");
  const isTrialActive = Boolean(
    !user.isAdmin &&
    (user.trialStatus === "ACTIVE" || user.effectiveStatus === "TRIAL_ACTIVE") &&
    user.trialEndsAt
  );

  useEffect(() => {
    if (!isTrialActive || !user.trialEndsAt) return;
    const updateCountdown = () => {
      const endsAt = new Date(user.trialEndsAt!).getTime();
      const diff = endsAt - Date.now();
      if (diff <= 0) {
        setTrialTimeLeft("Ended");
        window.location.reload();
        return;
      }
      const days = Math.floor(diff / (24 * 3600 * 1000));
      const hours = Math.floor((diff % (24 * 3600 * 1000)) / (3600 * 1000));
      const mins = Math.floor((diff % (3600 * 1000)) / (60 * 1000));
      if (days > 0) {
        setTrialTimeLeft(`${days}d ${hours}h left`);
      } else if (hours > 0) {
        setTrialTimeLeft(`${hours}h ${mins}m left`);
      } else {
        const secs = Math.floor((diff % (60 * 1000)) / 1000);
        setTrialTimeLeft(`${mins}m ${secs}s left`);
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 10000);
    return () => clearInterval(interval);
  }, [isTrialActive, user.trialEndsAt]);
  const setCreateOpen = useNexus(s => s.setCreateWorkspaceOpen);

  const realWorkspaces = useNexus(s => s.workspaces);
  const activeWorkspaces = realWorkspaces.filter(w => w.status === "ACTIVE");

  const currentWorkspace = activeWorkspaces.find(w => w.id === workspaceId);

  const handleSelectWorkspace = (id: string | null) => {
    if (enter(id)) {
      useNexus.setState({ workspaceMenuOpen: false });
      if (id) {
        router.push("/app/w/" + encodeURIComponent(id) + (immigrationIds.includes(id) ? "/immigration" : ""));
      } else {
        router.push("/app?all=1");
      }
    }
  };

  return (
    <header className="topbar">
      <button className="brand" aria-label="NEXUS home" onClick={() => handleSelectWorkspace(null)}>
        <NexusMark />
        <span>NEXUS</span>
      </button>
      <div className="header-divider" />
      <div className="workspace-switcher">
        <button
          className={`workspace-trigger ${menu ? "open" : ""}`}
          aria-expanded={menu}
          aria-haspopup="menu"
          onClick={() => useNexus.setState({ workspaceMenuOpen: !menu })}
        >
          <span>{currentWorkspace ? currentWorkspace.name : "All workspaces"}</span>
          <ChevronDown size={13} />
        </button>
        {menu && (
          <>
            <button
              className="dismiss-menu"
              aria-label="Close workspace menu"
              tabIndex={-1}
              onClick={() => useNexus.setState({ workspaceMenuOpen: false })}
            />
            <div
              className="workspace-menu glass"
              role="menu"
              onKeyDown={event => {
                if (event.key === "Escape") useNexus.setState({ workspaceMenuOpen: false });
                if (["ArrowDown", "ArrowUp"].includes(event.key)) {
                  event.preventDefault();
                  const items = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]")
                  );
                  const index = items.indexOf(document.activeElement as HTMLButtonElement);
                  items[
                    (index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length
                  ]?.focus();
                }
              }}
            >
              <p className="eyebrow">YOUR WORKSPACES</p>
              <button
                role="menuitem"
                className={!workspaceId ? "current" : ""}
                onClick={() => handleSelectWorkspace(null)}
              >
                <Network size={16} />
                <span>
                  All workspaces
                  <small>Owner overview</small>
                </span>
                {!workspaceId && <span className="menu-check">✓</span>}
              </button>
              {activeWorkspaces.map(w => {
                const item = w as typeof w & { shortName?: string; kind?: string };
                const isPersonal = item.type ? item.type === "PERSONAL" : item.kind === "personal";
                const roleDesc = item.role ? ` · ${item.role}` : "";
                const displayName: string = item.shortName || item.name || "Workspace";
                return (
                  <button
                    key={item.id}
                    role="menuitem"
                    className={workspaceId === item.id ? "current" : ""}
                    onClick={() => handleSelectWorkspace(item.id)}
                  >
                    <NexusMark size={18} />
                    <span>
                      {displayName}
                      <small>
                        {isPersonal ? "Personal workspace" : immigrationIds.includes(item.id) ? "Immigration · Cases" : `Business workspace${roleDesc}`}
                      </small>
                    </span>
                    {workspaceId === item.id && <span className="menu-check">✓</span>}
                  </button>
                );
              })}

              <div style={{ padding: "6px 4px 4px", borderTop: "1px solid rgba(181,162,212,0.12)", marginTop: "4px" }}>
                <button
                  role="menuitem"
                  className="control secondary full-width"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    justifyContent: "flex-start",
                    fontSize: "12px",
                    padding: "8px 12px",
                    width: "100%",
                  }}
                  onClick={() => {
                    useNexus.setState({ workspaceMenuOpen: false });
                    setCreateOpen(true);
                  }}
                >
                  <Plus size={14} />
                  <span>Create Business Workspace</span>
                </button>
              </div>

              {workspaceId && (
                <div style={{ padding: "2px 4px 6px", display: "flex", flexDirection: "column", gap: "2px" }}>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{ display: "flex", alignItems: "center", gap: "8px", justifyContent: "flex-start", fontSize: "12px", padding: "8px 12px", width: "100%" }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      window.dispatchEvent(new Event(WELCOME_EVENT));
                    }}
                  >
                    <Rocket size={14} />
                    <span>Getting started</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{ display: "flex", alignItems: "center", gap: "8px", justifyContent: "flex-start", fontSize: "12px", padding: "8px 12px", width: "100%" }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/ai`);
                    }}
                  >
                    <Cpu size={14} />
                    <span>AI Setup</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      justifyContent: "flex-start",
                      fontSize: "12px",
                      padding: "8px 12px",
                      width: "100%",
                    }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/workforce`);
                    }}
                  >
                    <Bot size={14} />
                    <span>AI Workforce</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      justifyContent: "flex-start",
                      fontSize: "12px",
                      padding: "8px 12px",
                      width: "100%",
                    }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/workforce/catalogue`);
                    }}
                  >
                    <Sparkles size={14} />
                    <span>Agent Catalogue</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      justifyContent: "flex-start",
                      fontSize: "12px",
                      padding: "8px 12px",
                      width: "100%",
                    }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/second-brain`);
                    }}
                  >
                    <Brain size={14} style={{ color: "#00E5FF" }} />
                    <span style={{ color: "#f0ebfa" }}>Second Brain & Knowledge</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      justifyContent: "flex-start",
                      fontSize: "12px",
                      padding: "8px 12px",
                      width: "100%",
                    }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/connections`);
                    }}
                  >
                    <Plug size={14} />
                    <span>Integration Hub</span>
                  </button>
                  <button
                    role="menuitem"
                    className="control secondary full-width"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      justifyContent: "flex-start",
                      fontSize: "12px",
                      padding: "8px 12px",
                      width: "100%",
                    }}
                    onClick={() => {
                      useNexus.setState({ workspaceMenuOpen: false });
                      router.push(`/app/w/${workspaceId}/settings`);
                    }}
                  >
                    <Settings size={14} />
                    <span>Workspace Settings</span>
                  </button>
                </div>
              )}

              <div className="menu-note">
                <ShieldCheck size={13} /> Each workspace is isolated
              </div>
            </div>
          </>
        )}
      </div>
      <div className="header-actions">
        <HelpButton />
        {isTrialActive && (
          <div
            className="trial-countdown-badge"
            title="NEXUS free trial active"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px 10px",
              borderRadius: "9999px",
              fontSize: "11px",
              fontWeight: 600,
              background: "rgba(168, 85, 247, 0.12)",
              border: "1px solid rgba(168, 85, 247, 0.35)",
              color: "#d8b4fe",
              letterSpacing: "0.02em",
              userSelect: "none",
            }}
          >
            <Clock size={12} style={{ color: "#c084fc" }} />
            <span>Trial: {trialTimeLeft || "Active"}</span>
          </div>
        )}
        <button
          className="palette-trigger"
          aria-label="Open command palette"
          onClick={() => useNexus.setState({ paletteOpen: true })}
        >
          <Search size={16} />
          <span className="sr-only">Search</span>
          <kbd>⌘ K</kbd>
        </button>
        <IconControl
          label="View approvals"
          onClick={() => open("approvals")}
        >
          <Bell size={17} />
        </IconControl>
        {user.isAdmin && (
          <button
            className="control secondary"
            style={{
              padding: "4px 8px",
              borderRadius: "6px",
              fontSize: "11px",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              border: "1px solid rgba(168, 85, 247, 0.4)",
              background: "rgba(168, 85, 247, 0.15)",
              color: "#d8b4fe",
              fontWeight: 600,
              cursor: "pointer",
            }}
            onClick={() => router.push("/karthik-nexusai")}
            title="Open Admin Gateway"
          >
            <ShieldCheck size={13} />
            <span>Admin</span>
          </button>
        )}
        <button
          className="avatar"
          aria-label={`${userName(user)}’s profile and preferences`}
          onClick={() => open("settings")}
        >
          {userName(user).slice(0, 1).toUpperCase()}
        </button>
      </div>
    </header>
  );
}
