"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Building2, FolderOpen, House, LogOut, RefreshCw, Settings2 } from "lucide-react";
import type { ActionResult, Dashboard } from "@/lib/nexus/immigration/types";
import { Alert, Brand, json, Loading, message, request, RequestError } from "./ui";
import CaseList, { WorkspaceSettings } from "./CaseList";
import CaseReview from "./CaseReview";
import s from "./workspace.module.css";

type Props = {workspaceId: string; initialCaseId?: string};
type Action = "questionnaire" | "schedule" | "create" | "checklist" | "confirm" | "link" | "revoke" | "verify" | "resolve" |
  "transcribe" | "assign" | "draft" | "edit" | "approve" | "reject" | "cancel" | "retry" | "reconcile" | "export" | "settings" |
  "ksk-inbox-link" | "ksk-renew-link" | "prepare-pack" | "approve-pack" | "retry-workflow" | "approve-template";

export type Controls = {
  url: string;
  base: string;
  busy: boolean;
  error: string;
  clear: () => void;
  run: (action: Action, fields?: object) => Promise<ActionResult | undefined>;
};

export default function ImmigrationClient(props: Props) {
  // Unmount every case-bound draft, preview and upload link on a context change.
  return <Workspace key={props.workspaceId + "/" + props.initialCaseId} {...props}/>;
}

function Workspace({workspaceId, initialCaseId}: Props) {
  const router = useRouter();
  const query = useSearchParams();
  const url = "/app/w/" + encodeURIComponent(workspaceId) + "/immigration";
  const base = "/api/workspaces/" + encodeURIComponent(workspaceId) + "/immigration";
  const endpoint = base + (initialCaseId ? "?caseId=" + encodeURIComponent(initialCaseId) : "");
  const [data, setData] = useState<Dashboard>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const reading = useRef(false);
  const view = initialCaseId ? "cases" : query.get("view") || "home";

  const refresh = useCallback(async () => {
    const id = ++generation.current;
    reading.current = true;
    try {
      const next = await json<Dashboard>(endpoint);
      if (generation.current === id) {
        setData(next);
        setLoadError("");
      }
    } catch (err) {
      if (generation.current !== id) return;
      if (err instanceof RequestError && [401, 403, 404].includes(err.status)) setData(undefined);
      setLoadError(message(err));
    } finally {
      if (generation.current === id) reading.current = false;
    }
  }, [endpoint]);

  useEffect(() => {
    // The packaged and local servers remain reachable when Wi-Fi disconnects.
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
    const update = () => {
      if (!locked.current && !reading.current && !document.hidden && (loopback || navigator.onLine)) void refresh();
    };
    const offline = () => {
      if (!loopback) setLoadError("You’re offline. Reconnect to update this workspace.");
    };
    // Defer opening the first request until the subscription is live.
    const initial = window.setTimeout(loopback || navigator.onLine ? update : offline, 0);
    const timer = window.setInterval(update, initialCaseId ? 5000 : 20000);
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", update);
    };
  }, [initialCaseId, refresh]);

  async function run(action: Action, fields?: object) {
    if (locked.current) return;
    locked.current = true;
    generation.current++;
    setBusy(true);
    setError("");
    try {
      const scope = data?.selected && action !== "settings" ?
        {caseId: data.selected.id, revision: data.selected.revision} : {};
      const result = await json<ActionResult>(base, {action, ...scope, ...fields});
      if (action === "assign" && fields && "role" in fields && fields.role === "REMOVE" &&
          "userId" in fields && fields.userId === data?.userId) {
        setData(undefined);
        router.replace(url + "?view=cases");
      } else if (action === "create" && result.caseId) {
        router.push(url + "/" + encodeURIComponent(result.caseId));
      } else {
        await refresh();
      }
      return result;
    } catch (err) {
      setError(message(err));
      await refresh();
    } finally {
      reading.current = false;
      locked.current = false;
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      await request("/api/auth/session", {method: "DELETE"});
      window.location.replace("/login");
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  const ops: Controls = {url, base, run, busy, error, clear: () => setError("")};
  const nav = [
    {key: "home", label: "Home", icon: House, href: url},
    {key: "cases", label: "Cases", icon: FolderOpen, href: url + "?view=cases"},
    {key: "settings", label: "Settings", icon: Settings2, href: url + "?view=settings"},
  ];
  return <div className={s.shell}>
    <header className={s.header}>
      <div className={s.bar}>
        <Link className={s.logo} href={url}><Brand/><span>Immigration</span></Link>
        <nav className={s.nav} aria-label="Immigration">
          {nav.map(({key, label, href, icon: Icon}) =>
            <Link key={key} aria-current={view === key ? "page" : undefined} href={href}
              onClick={ops.clear}><Icon size={17}/>{label}</Link>)}
        </nav>
        <div className={s.profile}>
          {data?.local && <span className={s.demo}>Local demo</span>}
          <span className={s.user}>{data?.userName}</span>
          <button className={s.iconButton} aria-label="Sign out" title="Sign out" onClick={signOut} disabled={busy}><LogOut size={17}/></button>
        </div>
      </div>
    </header>
    <main className={s.main}>
      <div className={s.crumb}>
        <Link href="/app?all=1" prefetch={false}><ArrowLeft size={15}/>All workspaces</Link>
        {data && <><span>/</span><span><Building2 size={15}/>{data.workspaceName}</span></>}
        <button className={s.iconButton} type="button" aria-label="Refresh workspace" title="Refresh workspace"
          disabled={refreshing || busy} onClick={async () => {
            setRefreshing(true);
            await refresh();
            setRefreshing(false);
          }}><RefreshCw size={16} className={refreshing ? s.spin : ""}/></button>
      </div>
      {loadError && <Alert>{loadError} <button onClick={refresh} className={s.inlineLink}>Retry</button></Alert>}
      {data?.enabled && data.local && data.scanner.startsWith("Synthetic") && view !== "settings" &&
        <details className={s.walkthrough}>
          <summary>How to try a sample case</summary>
          <ol>
            <li>Select <strong>New case</strong>. The first case contains fictional sample details. Check them, create the case and confirm the checklist.</li>
            <li>Choose <strong>Create upload link</strong>, then <strong>Open upload page</strong>. Use the sample menus to upload passport.pdf and employment-letter.pdf.</li>
            <li>Return to the case, refresh and draft a reminder for the payslip. Leave it unapproved. Upload payslip.pdf in the applicant window.</li>
            <li>Refresh and open <strong>Show discrepancies</strong>. Compare the two salary figures, then upload corrected-payslip.pdf under Payslip.</li>
            <li>Inspect version 2, resolve the finding, and verify all three documents. Export and download the review pack.</li>
          </ol>
          <p>Use fictional documents only. This demo does not send messages or file an application.</p>
        </details>}
      {!data ? !loadError && <Loading>Opening workspace…</Loading> :
        view === "settings" || !data.enabled ? <WorkspaceSettings data={data} ops={ops}/> :
        initialCaseId && data.selected ? <CaseReview data={data} detail={data.selected} ops={ops}/> :
        initialCaseId ? <Alert>Case unavailable. <Link href={url}>Return home</Link></Alert> :
        <CaseList key={view} data={data} ops={ops} home={view === "home"}/>}
    </main>
  </div>;
}
