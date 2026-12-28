"use client";
import { Component, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ChevronLeft, LayoutGrid, LockKeyhole, Network, ShieldCheck, X } from "lucide-react";
import { useNexus } from "@/lib/nexus/store";
import WorkspaceDirectory from "./WorkspaceDirectory";
import { useAuth } from "@/components/auth/AuthProvider";
import { userName } from "@/lib/auth/types";
import { greeting, localDate, localTime } from "@/lib/nexus/format";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import FirstRunWelcome from "./FirstRunWelcome";
import { NAVIGATE_EVENT } from "@/lib/nexus/chat-events";
import TopBar from "./TopBar";
import CommandDock from "./CommandDock";
import SubscriptionGateLockedScreen from "./SubscriptionGateLockedScreen";
import TodayBriefCard from "./TodayBriefCard";
import { Control, IconControl, NexusMark, useFocusLayer } from "./Primitives";

const NeuralWorld = dynamic(() => import("./scene/NeuralWorld"), {
  ssr: false,
  loading: () => (
    <div className="scene-loading">
      <NexusMark size={42} />
      <span>Forming your neural space</span>
    </div>
  ),
});
const ContextPanel = dynamic(() => import("./ContextPanel"));
const CommandPalette = dynamic(() => import("./CommandPalette"));
const CreateWorkspaceModal = dynamic(() => import("./CreateWorkspaceModal"));
const NexusResultWindow = dynamic(() => import("./NexusResultWindow"));
const NexusMultiFloatingWorkspace = dynamic(() => import("./NexusMultiFloatingWorkspace"));

class SceneBoundary extends Component<{ children: ReactNode; onUnavailable: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onUnavailable(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const noWorkspaces: WorkspaceViewModel[] = [];
const noImmigrationIds: string[] = [];

export default function NexusApp({
  directory = false,
  labEnabled = false,
  initialWorkspaceId = null,
  initialWorkspaces = noWorkspaces,
  immigrationIds = noImmigrationIds,
}: {
  directory?: boolean;
  labEnabled?: boolean;
  initialWorkspaceId?: string | null;
  initialWorkspaces?: WorkspaceViewModel[];
  immigrationIds?: string[];
}) {
  const router = useRouter();
  const { user } = useAuth();
  const workspaceId = useNexus(s => s.workspaceId);
  const execution = useNexus(s => s.execution);
  const resultWindowOpen = useNexus(s => s.resultWindowOpen);
  const lastCompletedResult = useNexus(s => s.lastCompletedResult);
  const welcome = useNexus(s => s.welcomeOpen);
  const panel = useNexus(s => s.panel);
  const palette = useNexus(s => s.paletteOpen);
  const creatingWorkspace = useNexus(s => s.createWorkspaceOpen);
  const notice = useNexus(s => s.notice);
  const reduced = useNexus(s => s.reducedMotion);
  const welcomeRef = useFocusLayer(welcome, () => {});
  const [now, setNow] = useState<Date | null>(null);
  const [mobile, setMobile] = useState(false);
  const [ready, setReady] = useState(false);
  const [spatial, setSpatial] = useState(false);
  const mapVisible = ready && !mobile && spatial;
  const setView = useCallback((enabled: boolean) => {
    setSpatial(enabled);
    try { localStorage.setItem("nexus.workspace.view", enabled ? "map" : "grid"); }
    catch { /* Private windows may block preferences. */ }
  }, []);
  const mapUnavailable = useCallback(() => {
    setView(false);
    useNexus.setState({ notice: "3D view unavailable. Your tools are available in the grid." });
  }, [setView]);

  const realWorkspaces = useNexus(s => s.workspaces);
  const currentWorkspace = realWorkspaces.find(w => w.id === workspaceId);

  // The home-screen circles ask to open their page.
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const to = (e as CustomEvent<string>).detail;
      if (typeof to === "string" && to.startsWith("/app/")) router.push(to);
    };
    window.addEventListener(NAVIGATE_EVENT, onNavigate);
    return () => window.removeEventListener(NAVIGATE_EVENT, onNavigate);
  }, [router]);

  useEffect(() => {
    if (!user.hasActiveSubscription && !user.isAdmin) return;
    const previousAccountId = useNexus.getState().accountId;
    if (previousAccountId && previousAccountId !== user.id) useNexus.getState().resetDemo();
    useNexus.setState({ accountId: user.id, workspaces: initialWorkspaces });

    const id = directory ? null : initialWorkspaceId;
    const store = useNexus.getState();
    if (id !== store.workspaceId) store.enterWorkspace(id);
    else if (id && !immigrationIds.includes(id)) void store.loadWorkforce(id);
  }, [directory, initialWorkspaceId, initialWorkspaces, immigrationIds, user.id, user.hasActiveSubscription, user.isAdmin]);

  // The workspace menu and 3D map enter through this store.
  // Wait for the page's initial selection before considering a retained store ID.
  useEffect(() => {
    if (ready && workspaceId && user.hasActiveSubscription && immigrationIds.includes(workspaceId)) {
      router.push(`/app/w/${encodeURIComponent(workspaceId)}/immigration`);
    }
  }, [ready, workspaceId, immigrationIds, user.hasActiveSubscription, router]);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 60000);
    const media = window.matchMedia("(max-width: 760px)");
    const onResize = () => setMobile(media.matches);
    const frame = window.requestAnimationFrame(() => {
      setNow(new Date());
      onResize();
      try { setSpatial(localStorage.getItem("nexus.workspace.view") === "map"); }
      catch { /* The grid works without local storage. */ }
      setReady(true);
    });
    media.addEventListener("change", onResize);

    const key = (e: KeyboardEvent) => {
      const state = useNexus.getState();
      if (state.welcomeOpen || state.createWorkspaceOpen) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useNexus.setState(s => ({ paletteOpen: !s.paletteOpen }));
      }
      if (e.key === "Escape") {
        if (state.paletteOpen) useNexus.setState({ paletteOpen: false });
        else if (state.workspaceMenuOpen) useNexus.setState({ workspaceMenuOpen: false });
        else useNexus.setState({ panel: null, selectedId: null });
      }
    };

    window.addEventListener("keydown", key);
    return () => {
      clearInterval(tick);
      window.cancelAnimationFrame(frame);
      media.removeEventListener("change", onResize);
      window.removeEventListener("keydown", key);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useNexus.setState({ notice: null }), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const isPersonal = currentWorkspace?.type === "PERSONAL";
  const wsRegion = currentWorkspace?.region ?? user.settings.region;

  if (!user.hasActiveSubscription && !user.isAdmin) {
    return <SubscriptionGateLockedScreen user={user} />;
  }

  return (
    <main
      className={`nexus-app ${mapVisible ? "map-view" : "grid-view"} ${panel && panel !== "approvals" ? "has-panel" : ""} ${
        panel === "approvals" ? "has-decision" : ""
      } ${welcome ? "is-welcome" : ""} ${reduced ? "reduced-motion" : ""}`}
    >
      <div className="world-shell" inert={welcome || undefined}>
        <a className="skip-link" href={workspaceId ? "#nexus-command" : "#workspace-directory"}>
          {workspaceId ? "Skip to command" : "Skip to workspaces"}
        </a>
        <TopBar immigrationIds={immigrationIds} />

        <div className="space-heading">
          {!workspaceId && <p className="directory-date">{now ? localDate(now, user.settings) : user.settings.timezone}</p>}
          {workspaceId && (
            <button
              className="back-to-world"
              onClick={() => {
                if (useNexus.getState().enterWorkspace(null)) router.push("/app?all=1");
              }}
            >
              <ChevronLeft size={13} />
              All workspaces
            </button>
          )}
          <h1>
            {currentWorkspace && !isPersonal
              ? currentWorkspace.name
              : `${now ? greeting(user.settings) : "Welcome"}, ${userName(user)}.`}
          </h1>
          {currentWorkspace && (
            <p className="heading-detail">
              <LockKeyhole size={10} />
              {isPersonal ? "Personal" : "Business"} workspace · {wsRegion === "SG" ? "Singapore" : wsRegion}
            </p>
          )}
          {!workspaceId && <p className="heading-detail">Choose a workspace to open its agents, files and tools.</p>}
          {currentWorkspace && workspaceId && mapVisible && <TodayBriefCard key={workspaceId} workspaceId={workspaceId} />}
        </div>

        {ready && !mobile && <button type="button" className="view-switch" onClick={() => setView(!mapVisible)}>
          {mapVisible ? <LayoutGrid size={16}/> : <Network size={16}/>}
          {mapVisible ? "Grid view" : "3D view"}
        </button>}
        {mapVisible ? (
          <SceneBoundary onUnavailable={mapUnavailable}>
            <NeuralWorld onUnavailable={mapUnavailable} />
          </SceneBoundary>
        ) : <WorkspaceDirectory immigrationIds={immigrationIds}/>}

        <div className="space-footer">
          <div className="network-legend">
            <span>
              <i className="legend-line" />
              Standby
            </span>
            <span>
              <i className="legend-line energy" />
              Working
            </span>
            <span>
              <i className="legend-checkpoint" />
              Approval
            </span>
          </div>
          <div className="spatial-hint">
            <Network size={12} />
            <span>
              {execution && !["complete", "rejected"].includes(execution.phase)
                ? `NEXUSBOT EXECUTING · ${execution.specialistName || "Specialist"} active`
                : mapVisible ? "Choose a circle to get started" : "Ready"}
            </span>
            {(execution?.result || lastCompletedResult?.result) && !resultWindowOpen && (
              <button
                className="reopen-result-pill"
                onClick={() => useNexus.setState({ resultWindowOpen: true })}
                style={{
                  background: "rgba(105, 240, 174, 0.12)",
                  border: "1px solid rgba(105, 240, 174, 0.35)",
                  color: "#69f0ae",
                  borderRadius: "4px",
                  padding: "2px 8px",
                  fontSize: "10px",
                  cursor: "pointer",
                  marginLeft: "10px",
                }}
              >
                View Last Result
              </button>
            )}
          </div>
          <div className="local-clock">
            {now
              ? `${localDate(now, user.settings)} · ${localTime(now, user.settings)} · ${user.settings.timezone}`
              : user.settings.timezone}
          </div>
        </div>

        {execution && <NexusMultiFloatingWorkspace />}
        {(execution || lastCompletedResult) && <NexusResultWindow labEnabled={labEnabled} />}
        {workspaceId && <CommandDock />}
        {workspaceId && <FirstRunWelcome workspaceId={workspaceId} userId={user.id} currentName={userName(user)} />}
        {panel && <ContextPanel />}
        {palette && <CommandPalette />}
        {creatingWorkspace && <CreateWorkspaceModal />}

        {notice && (
          <div className="nexus-toast" role="status">
            <NexusMark size={19} />
            <span>{notice}</span>
            <IconControl label="Dismiss notification" onClick={() => useNexus.setState({ notice: null })}>
              <X size={13} />
            </IconControl>
          </div>
        )}
      </div>

      {welcome && (
        <div ref={welcomeRef} className="welcome-layer" role="dialog" aria-modal="true" aria-label="Enter your workspace">
          <div className="welcome-content">
            <span className="welcome-wordmark">
              <NexusMark size={26} />
              NEXUS
            </span>
            <p className="eyebrow">YOUR PRIVATE INTELLIGENCE</p>
            <h2>Welcome, {userName(user)}.</h2>
            <p>Your workspaces are ready.</p>
            <Control variant="primary" onClick={() => useNexus.setState({ welcomeOpen: false })}>
              Enter NEXUS
            </Control>
            <span className="welcome-disclosure">
              <ShieldCheck size={13} />
              {user.settings.region} · Secure session
            </span>
            <span className="welcome-note">Private intelligence operating system · Singapore standard</span>
          </div>
        </div>
      )}
    </main>
  );
}
