"use client";

import { useEffect, useRef, useState } from "react";
import { customerProduct } from "@/lib/nexus/customer-work/products";
import { featureAvailable } from "@/lib/nexus/product-profile";
import Link from "next/link";
import { LayoutGrid, Bot, Brain, Briefcase, Building2, Cpu, FileText, HardHat, Landmark, PackageSearch, Plug, Rocket, Settings, ShieldCheck, ShoppingCart, Sparkles, Sun, Users, Workflow } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import { NexusMark } from "./Primitives";
import HelpButton from "./HelpButton";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";

/** The server decides who can open Product Finder. */
function useProductFinderVisible(userId: string | undefined): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!userId || !featureAvailable("product-finder")) return;
    const controller = new AbortController();
    fetch("/api/product-finder/access", { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ canSwitch?: unknown }>) : null))
      .then((data) => {
        if (!controller.signal.aborted) setVisible(data?.canSwitch === true);
      })
      .catch(() => {
        // Hidden unless the server says yes.
      });
    return () => controller.abort();
  }, [userId]);
  return visible;
}

/** Real Estate Automator shows in the menu only while the Property Agent Pack is on in this workspace. */
function useRealEstateVisible(workspaceId: string): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!featureAvailable("real-estate")) return;
    const controller = new AbortController();
    fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/packs`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<{ packs?: Array<{ key?: unknown; enabled?: unknown }> }>) : null))
      .then((data) => {
        if (!controller.signal.aborted) setVisible(Boolean(data?.packs?.some((p) => p.key === "property_agent" && p.enabled === true)));
      })
      .catch(() => {
        // Hidden unless the server says the pack is on.
      });
    return () => controller.abort();
  }, [workspaceId]);
  return visible;
}

type WorkspaceSection =
  | "customers" | "setup" | "today" | "systems" | "workforce" | "catalogue" | "ai" | "connections"
  | "approvals" | "members" | "settings" | "second-brain" | "packs" | "boardroom"
  | "product-finder" | "real-estate" | "invoices" | "shopping" | "safety";

export default function WorkspaceSubpageHeader({
  workspace,
  activeTab,
}: {
  workspace: WorkspaceViewModel;
  activeTab: WorkspaceSection;
}) {
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const isPersonal = workspace.type === "PERSONAL";
  const finderVisible = useProductFinderVisible(user?.id);
  const realEstateVisible = useRealEstateVisible(workspace.id);
  const prefix = `/app/w/${encodeURIComponent(workspace.id)}`;

  const navItems = [
    { id: "today", label: "Today", icon: Sun },
    ...(!isPersonal && ["OWNER", "ADMIN"].includes(workspace.role) ? [{ id: "customers", label: "Customer work", icon: Briefcase }] : []),
    { id: "workforce", label: "AI Workforce", icon: Bot },
    { id: "catalogue", path: "workforce/catalogue", label: "Agent Catalogue", icon: Sparkles },
    { id: "connections", label: "Integrations", icon: Plug },
    { id: "second-brain", label: "Second Brain", icon: Brain },
    { id: "approvals", label: "Approvals", icon: ShieldCheck },
    ...(isPersonal ? [] : [{ id: "systems", label: "Business Systems", icon: Workflow }]),
    { id: "boardroom", label: "Boardroom", icon: Landmark },
    { id: "invoices", label: "Invoices", icon: FileText },
    { id: "shopping", label: "Shopping List", icon: ShoppingCart },
    ...(featureAvailable("packs") ? [{ id: "packs", label: "Industry Workspace", icon: Briefcase }] : []),
    ...(featureAvailable("safety") ? [{ id: "safety", label: "Site Safety", icon: HardHat }] : []),
    ...(realEstateVisible || activeTab === "real-estate"
      ? [{ id: "real-estate", label: "Real Estate", icon: Building2 }]
      : []),
    ...(finderVisible || activeTab === "product-finder"
      ? [{ id: "product-finder", label: "Product Finder", icon: PackageSearch }]
      : []),
    { id: "setup", path: "setup?step=resume", label: "Getting Started", icon: Rocket },
    { id: "ai", label: "AI Setup", icon: Cpu },
    { id: "members", label: "Members", icon: Users },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  useEffect(() => {
    const nav = navRef.current;
    const link = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !link) return;
    const reveal = () => {
      if (expanded) return;
      const bounds = nav.getBoundingClientRect();
      const current = link.getBoundingClientRect();
      if (current.top < bounds.top || current.bottom > bounds.bottom) {
        nav.scrollTop += current.top - bounds.top - (nav.clientHeight - current.height) / 2;
      }
      if (current.left < bounds.left || current.right > bounds.right) {
        nav.scrollLeft += current.left - bounds.left - (nav.clientWidth - current.width) / 2;
      }
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    reveal();
    return () => observer.disconnect();
  }, [activeTab, expanded, finderVisible, realEstateVisible]);

  return (
    <header
      className="workspace-subpage-nav"
      onKeyDown={event => {
        if (expanded && event.key === "Escape") {
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="subpage-nav-left">
        <Link href="/app?all=1" className="subpage-nav-brand" aria-label="All workspaces">
          <NexusMark size={22} />
          <span>{customerProduct().speciality ? customerProduct().brand : "NEXUS"}</span>
        </Link>
        <span className="subpage-nav-divider" aria-hidden="true">/</span>
        <Link href={prefix} className="subpage-nav-workspace" title="Open workspace home">
          <span>{workspace.name}</span>
          <span className={`subpage-ws-badge ${isPersonal ? "personal" : "business"}`}>
            {workspace.type}
          </span>
        </Link>
      </div>
      <button
        type="button" ref={toggle} className="sections-toggle"
        aria-controls="workspace-sections" aria-expanded={expanded}
        aria-label="All workspace sections" title="All workspace sections"
        onClick={() => setExpanded(value => !value)}
      >
        <LayoutGrid size={17} aria-hidden="true" />
        <span>Sections</span>
      </button>
      <nav id="workspace-sections" ref={navRef} className={`subpage-nav-tabs${expanded ? " expanded" : ""}`} aria-label="Workspace sections">
        {navItems.map(({ id, path, label, icon: Icon }) => (
          <Link
            key={id}
            href={`${prefix}/${path ?? id}`}
            prefetch={false}
            onClick={() => setExpanded(false)}
            data-section={id}
            aria-current={id === activeTab ? "page" : undefined}
            className={`subpage-tab-link ${id === activeTab ? "active" : ""}`}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
      <div className="subpage-nav-right">
        <HelpButton />
        {user && (
          <Link
            href="/app/profile"
            className="subpage-user-avatar"
            aria-label={`Edit profile for ${userName(user)}`}
          >
            {userName(user).slice(0, 1).toUpperCase()}
          </Link>
        )}
      </div>
    </header>
  );
}
