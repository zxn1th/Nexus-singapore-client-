"use client";

import { useEffect, useState } from "react";
import { featureAvailable } from "@/lib/nexus/product-profile";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, Brain, Briefcase, Building2, ChevronRight, Cpu, Landmark, Network, PackageSearch, Plug, Rocket, Settings, ShieldCheck, Sparkles, Sun, Users, Workflow } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import { NexusMark } from "./Primitives";
import HelpButton from "./HelpButton";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";
import { SETUP_PROGRESS_EVENT, TOUR_STEP_IDS, countDone, normaliseProgress } from "@/lib/ai/setup-tour";

/** How many Getting started tour steps are done in this workspace (null until loaded). */
function useTourDoneCount(workspaceId: string): number | null {
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workspaces/${workspaceId}/setup/progress`)
      .then((res) => (res.ok ? (res.json() as Promise<{ done?: unknown }>) : null))
      .then((data) => {
        if (!cancelled && typeof data?.done === "number") setDone(data.done);
      })
      .catch(() => {
        // The indicator is optional; the menu item still works without it.
      });
    const onSaved = (event: Event) => {
      const detail = (event as CustomEvent<{ workspaceId?: string; progress?: unknown }>).detail;
      if (detail?.workspaceId === workspaceId) setDone(countDone(normaliseProgress(detail.progress)));
    };
    window.addEventListener(SETUP_PROGRESS_EVENT, onSaved);
    return () => {
      cancelled = true;
      window.removeEventListener(SETUP_PROGRESS_EVENT, onSaved);
    };
  }, [workspaceId]);
  return done;
}

/** Product Finder is a test feature for the NEXUS Owner only; the server decides. Admins ask once per page. */
function useProductFinderVisible(isAdmin: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!isAdmin || !featureAvailable("product-finder")) return;
    let cancelled = false;
    fetch("/api/product-finder/access")
      .then((res) => (res.ok ? (res.json() as Promise<{ canSwitch?: unknown }>) : null))
      .then((data) => {
        if (!cancelled) setVisible(data?.canSwitch === true);
      })
      .catch(() => {
        // Hidden unless the server says yes.
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);
  return visible;
}

/** Real Estate Automator shows in the menu only while the Property Agent Pack is on in this workspace. */
function useRealEstateVisible(workspaceId: string): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!featureAvailable("real-estate")) return;
    let cancelled = false;
    fetch(`/api/workspaces/${workspaceId}/packs`)
      .then((res) => (res.ok ? (res.json() as Promise<{ packs?: Array<{ key?: unknown; enabled?: unknown }> }>) : null))
      .then((data) => {
        if (!cancelled) setVisible(Boolean(data?.packs?.some((p) => p.key === "property_agent" && p.enabled === true)));
      })
      .catch(() => {
        // Hidden unless the server says the pack is on.
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);
  return visible;
}

interface WorkspaceSubpageHeaderProps {
  workspace: WorkspaceViewModel;
  activeTab: "setup" | "today" | "systems" | "workforce" | "catalogue" | "ai" | "connections" | "approvals" | "members" | "settings" | "second-brain" | "packs" | "boardroom" | "product-finder" | "real-estate";
}

export default function WorkspaceSubpageHeader({
  workspace,
  activeTab,
}: WorkspaceSubpageHeaderProps) {
  const pathname = usePathname();
  const { user } = useAuth();

  const isPersonal = workspace.type === "PERSONAL";
  const tourDone = useTourDoneCount(workspace.id);
  const finderVisible = useProductFinderVisible(user?.isAdmin === true);
  const realEstateVisible = useRealEstateVisible(workspace.id);

  const navItems = [
    {
      id: "setup",
      label: "Getting started",
      // Once the tour has begun, the menu item resumes it.
      href: tourDone ? `/app/w/${workspace.id}/setup?step=tour` : `/app/w/${workspace.id}/setup`,
      icon: Rocket,
      active: activeTab === "setup",
      badge: tourDone === null ? undefined : `${tourDone}/${TOUR_STEP_IDS.length}`,
    },
    {
      id: "today",
      label: "Today",
      href: `/app/w/${workspace.id}/today`,
      icon: Sun,
      active: activeTab === "today",
    },
    // Business Systems is for business workspaces only.
    ...(isPersonal
      ? []
      : [
          {
            id: "systems",
            label: "Business Systems",
            href: `/app/w/${workspace.id}/systems`,
            icon: Workflow,
            active: activeTab === "systems",
          },
        ]),
    {
      id: "3d",
      label: "Workspace home",
      href: `/app/w/${workspace.id}`,
      icon: Network,
      active: false,
    },
    {
      id: "workforce",
      label: "AI Workforce",
      href: `/app/w/${workspace.id}/workforce`,
      icon: Bot,
      active: activeTab === "workforce",
    },
    {
      id: "catalogue",
      label: "Agent Catalogue",
      href: `/app/w/${workspace.id}/workforce/catalogue`,
      icon: Sparkles,
      active: activeTab === "catalogue",
    },
    {
      id: "ai",
      label: "AI Setup",
      href: `/app/w/${workspace.id}/ai`,
      icon: Cpu,
      active: activeTab === "ai",
    },
    {
      id: "second-brain",
      label: "Second Brain",
      href: `/app/w/${workspace.id}/second-brain`,
      icon: Brain,
      active: activeTab === "second-brain",
    },
    ...(featureAvailable("packs") ? [{
      id: "packs",
      label: "Industry workspace",
      href: `/app/w/${workspace.id}/packs`,
      icon: Briefcase,
      active: activeTab === "packs",
    }] : []),
    ...(realEstateVisible
      ? [
          {
            id: "real-estate",
            label: "Real Estate Automator",
            href: `/app/w/${workspace.id}/real-estate`,
            icon: Building2,
            active: activeTab === "real-estate",
          },
        ]
      : []),
    {
      id: "boardroom",
      label: "Boardroom",
      href: `/app/w/${workspace.id}/boardroom`,
      icon: Landmark,
      active: activeTab === "boardroom",
    },
    ...(finderVisible
      ? [
          {
            id: "product-finder",
            label: "Product Finder",
            href: `/app/w/${workspace.id}/product-finder`,
            icon: PackageSearch,
            active: activeTab === "product-finder",
          },
        ]
      : []),
    {
      id: "connections",
      label: "Integrations",
      href: `/app/w/${workspace.id}/connections`,
      icon: Plug,
      active: activeTab === "connections",
    },
    {
      id: "approvals",
      label: "Approvals",
      href: `/app/w/${workspace.id}/approvals`,
      icon: ShieldCheck,
      active: activeTab === "approvals",
    },
    {
      id: "members",
      label: "Members",
      href: `/app/w/${workspace.id}/members`,
      icon: Users,
      active: activeTab === "members",
    },
    {
      id: "settings",
      label: "Settings",
      href: `/app/w/${workspace.id}/settings`,
      icon: Settings,
      active: activeTab === "settings",
    },
  ];

  return (
    <header className="workspace-subpage-nav">
      {/* Brand & Breadcrumb */}
      <div className="subpage-nav-left">
        <Link href="/app?all=1" className="subpage-nav-brand" aria-label="NEXUS Global View">
          <NexusMark size={22} />
          <span>NEXUS</span>
        </Link>
        <span className="subpage-nav-divider">/</span>
        <Link href={`/app/w/${workspace.id}`} className="subpage-nav-workspace">
          <span>{workspace.name}</span>
          <span className={`subpage-ws-badge ${isPersonal ? "personal" : "business"}`}>
            {workspace.type}
          </span>
        </Link>
      </div>

      {/* Navigation Segmented Tabs */}
      <nav className="subpage-nav-tabs" aria-label="Workspace Sections" style={{ minWidth: 0, overflowX: "auto" }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.id}
              href={item.href}
              prefetch={false}
              aria-current={item.active ? "page" : undefined}
              className={`subpage-tab-link ${item.active ? "active" : ""}`}
            >
              <Icon size={14} />
              <span>{item.label}</span>
              {"badge" in item && item.badge && (
                <span
                  aria-label={`${item.badge} steps done`}
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: "999px",
                    background: "rgba(78, 205, 196, 0.15)",
                    color: "#4ecdc4",
                  }}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Right Controls */}
      <div className="subpage-nav-right">
        <HelpButton />
        <Link
          href={`/app/w/${workspace.id}`}
          className="subpage-3d-button"
          title="Open workspace home"
        >
          <Network size={14} />
          <span>Home</span>
          <ChevronRight size={12} />
        </Link>
        {user && (
          <Link
            href="/app/profile"
            className="subpage-user-avatar"
            title={`${userName(user)} · Edit Profile`}
          >
            {userName(user).slice(0, 1).toUpperCase()}
          </Link>
        )}
      </div>
    </header>
  );
}
