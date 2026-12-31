"use client";

import { startPageRequest } from "@/components/nexus/start-page-request";

import { errorMessage } from "@/lib/error-message";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, ShieldCheck, XCircle, AlertCircle, RefreshCw } from "lucide-react";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import WorkspaceSubpageHeader from "@/components/nexus/WorkspaceSubpageHeader";
import { NexusButton, useNexusToast } from "@/components/nexus/ui";
import ReelSchedulePanel from "./ReelSchedulePanel";

import type { PendingActionView as ApprovalAction } from "@/lib/nexus/connectors/pending-actions";

const POLL_MS = 15000;
const IMAGE_KEYS = ["imageUrl", "image_url", "mediaUrl", "media_url", "coverUrl"];

const STATUS_STYLE: Record<ApprovalAction["status"], { label: string; color: string }> = {
  PENDING: { label: "Waiting for you", color: "#fbbf24" },
  APPROVED: { label: "Approved", color: "#38bdf8" },
  EXECUTING: { label: "Running", color: "#38bdf8" },
  REVIEW_REQUIRED: { label: "Check with provider", color: "#fbbf24" },
  EXECUTED: { label: "Done", color: "#34d399" },
  FAILED: { label: "Failed", color: "#f87171" },
  REJECTED: { label: "Rejected", color: "#94a3b8" },
  EXPIRED: { label: "Expired", color: "#64748b" },
};

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

function InputDetails({ input }: { input: Record<string, unknown> }) {
  const images = IMAGE_KEYS.map((k) => input[k]).filter((v): v is string => typeof v === "string" && v.startsWith("https://"));
  const rows = Object.entries(input).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return (
    <div style={{ display: "grid", gap: "8px" }}>
      {images.map((src) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={src} src={src} alt="Media to be posted" style={{ maxWidth: "240px", maxHeight: "240px", borderRadius: "8px", objectFit: "cover" }} />
      ))}
      {rows.map(([key, value]) => (
        <div key={key} style={{ display: "grid", gridTemplateColumns: "140px 1fr", gap: "12px", fontSize: "13px" }}>
          <span style={{ color: "#64748b" }}>{key}</span>
          <span style={{ color: "#e2e8f0", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{formatValue(value)}</span>
        </div>
      ))}
    </div>
  );
}

export default function WorkspaceApprovalsClient({ workspace }: { workspace: WorkspaceViewModel }) {
  const { addToast } = useNexusToast();
  const [actions, setActions] = useState<ApprovalAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/approvals`, { cache: "no-store", signal });
      const data: { actions?: ApprovalAction[]; error?: string } = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load approvals.");
      if (signal?.aborted) return;
      setActions(data.actions || []);
      setLoadError(null);
    } catch (err) {
      if (!signal?.aborted) setLoadError(errorMessage(err, "Could not load approvals."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [workspace.id]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const cancel = startPageRequest(signal => {
      void load(signal);
      timer = setInterval(() => void load(signal), POLL_MS);
    });
    return () => {
      cancel();
      clearInterval(timer);
    };
  }, [load]);

  async function decide(action: ApprovalAction, decision: "APPROVE" | "REJECT" | "CONFIRM_COMPLETED" | "CONFIRM_FAILED") {
    setBusyId(action.id);
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/approvals/${action.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data: { action?: ApprovalAction; error?: string } = await res.json();
      if (!res.ok || !data.action) throw new Error(data.error || "The decision could not be saved.");
      const updated: ApprovalAction = data.action;
      if (decision.startsWith("CONFIRM_")) addToast({ type: "success", title: "Review saved", description: "The outcome was recorded without rerunning the action." });
      else if (updated.status === "REVIEW_REQUIRED") addToast({ type: "info", title: "Check with provider", description: updated.errorMessage || "The provider outcome is unknown." });
      else if (updated.status === "EXECUTED") addToast({ type: "success", title: "Done", description: `${updated.toolName} completed.` });
      else if (updated.status === "FAILED") addToast({ type: "error", title: "Approved but it failed", description: updated.errorMessage || "The service did not confirm the action." });
      else if (updated.status === "REJECTED") addToast({ type: "info", title: "Rejected", description: "Nothing was sent or changed." });
    } catch (err) {
      addToast({ type: "error", title: "Could not save your decision", description: errorMessage(err) });
    } finally {
      setBusyId(null);
      void load();
    }
  }

  const canDecide = workspace.role === "OWNER" || workspace.role === "ADMIN";
  const review = actions.filter((a) => a.status === "REVIEW_REQUIRED");
  const pending = actions.filter((a) => a.status === "PENDING");
  const history = actions.filter((a) => a.status !== "PENDING" && a.status !== "REVIEW_REQUIRED");

  return (
    <div className="workspace-subpage-layout">
      <WorkspaceSubpageHeader workspace={workspace} activeTab="approvals" />
      <main className="subpage-content" style={{ maxWidth: "1100px", margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "24px", gap: "16px" }}>
          <div>
            <h1 style={{ fontSize: "24px", fontWeight: 600, color: "#f8fafc", margin: "0 0 6px", display: "flex", alignItems: "center", gap: "10px" }}>
              <ShieldCheck size={22} color="#c084fc" /> Approvals
            </h1>
            <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0, maxWidth: "640px" }}>
              Agents never send, post, reply, delete or pay on their own. Each of those actions waits here until you approve it, and runs exactly as shown.
            </p>
          </div>
          <NexusButton variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={() => void load()}>
            Refresh
          </NexusButton>
        </div>

        {loadError && (
          <div style={{ color: "#f87171", fontSize: "13px", marginBottom: "16px", display: "flex", gap: "8px", alignItems: "center" }}>
            <AlertCircle size={14} /> {loadError}
          </div>
        )}

        <ReelSchedulePanel workspaceId={workspace.id} />

        {!canDecide && <p>Only owners and administrators can approve actions or confirm outcomes.</p>}
        {review.map((action) => (
          <section key={action.id} style={{ padding: "18px", marginBottom: "20px", border: "1px solid #b45309", borderRadius: "12px" }}>
            <h2 style={{ color: "#fbbf24", fontSize: "16px" }}>Check with provider · {action.toolName}</h2>
            <p>{action.connectorKey} · {action.decidedAt ? new Date(action.decidedAt).toLocaleString() : action.id}</p>
            <p>{action.summary}</p>
            <InputDetails input={action.input} />
            <p>{action.errorMessage} Confirming only updates this record.</p>
            {canDecide && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <NexusButton variant="success" size="sm" disabled={busyId !== null} onClick={() => void decide(action, "CONFIRM_COMPLETED")}>
                  Confirm completed
                </NexusButton>
                <NexusButton variant="danger" size="sm" disabled={busyId !== null} onClick={() => void decide(action, "CONFIRM_FAILED")}>
                  Confirm failed
                </NexusButton>
              </div>
            )}
          </section>
        ))}

        <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 12px" }}>Waiting for you ({pending.length})</h2>
        {!loading && pending.length === 0 && (
          <div style={{ color: "#64748b", fontSize: "14px", padding: "20px", border: "1px dashed rgba(255,255,255,0.08)", borderRadius: "12px", marginBottom: "28px" }}>
            Nothing to approve right now.
          </div>
        )}
        <div style={{ display: "grid", gap: "14px", marginBottom: "32px" }}>
          {pending.map((action) => (
            <div key={action.id} style={{ background: "rgba(15, 23, 42, 0.6)", border: "1px solid rgba(251, 191, 36, 0.3)", borderRadius: "14px", padding: "18px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", marginBottom: "10px" }}>
                <div>
                  <div style={{ fontSize: "15px", fontWeight: 600, color: "#f8fafc" }}>{action.toolName}</div>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    {action.connectorKey} · requested {new Date(action.createdAt).toLocaleString()} · expires {new Date(action.expiresAt).toLocaleString()}
                  </div>
                </div>
                {canDecide && <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                  <NexusButton variant="danger" size="sm" disabled={busyId !== null} onClick={() => void decide(action, "REJECT")}>
                    Reject
                  </NexusButton>
                  <NexusButton variant="success" size="sm" loading={busyId === action.id} disabled={busyId !== null} onClick={() => void decide(action, "APPROVE")}>
                    Approve & run
                  </NexusButton>
                </div>}
              </div>
              <p style={{ color: "#cbd5e1", fontSize: "14px", margin: "0 0 12px" }}>{action.summary}</p>
              <InputDetails input={action.input} />
            </div>
          ))}
        </div>

        <h2 style={{ fontSize: "15px", color: "#e2e8f0", margin: "0 0 12px" }}>History</h2>
        <div style={{ display: "grid", gap: "8px" }}>
          {history.length === 0 && !loading && <div style={{ color: "#64748b", fontSize: "14px" }}>No decisions yet.</div>}
          {history.map((action) => {
            const style = STATUS_STYLE[action.status];
            const Icon = action.status === "EXECUTED" ? CheckCircle2 : action.status === "FAILED" ? XCircle : action.status === "REJECTED" ? XCircle : Clock;
            return (
              <div key={action.id} style={{ display: "flex", gap: "12px", alignItems: "flex-start", padding: "12px 14px", borderRadius: "10px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
                <Icon size={16} color={style.color} style={{ marginTop: "2px", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "13px", color: "#e2e8f0" }}>
                    <strong>{action.toolName}</strong> · <span style={{ color: style.color }}>{style.label}</span>
                    {!action.executedAt && (action.status === "EXECUTED" || action.status === "FAILED") && action.result && typeof action.result === "object" && "reviewedAt" in action.result ? " · Confirmed manually" : ""}
                  </div>
                  <div style={{ fontSize: "13px", color: "#94a3b8", wordBreak: "break-word" }}>{action.summary}</div>
                  {action.errorMessage && <div style={{ fontSize: "12px", color: "#f87171", marginTop: "4px" }}>{action.errorMessage}</div>}
                  <div style={{ fontSize: "11px", color: "#64748b", marginTop: "4px" }}>
                    {new Date(action.createdAt).toLocaleString()}
                    {action.executedAt ? ` · ran ${new Date(action.executedAt).toLocaleString()}` : ""}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
