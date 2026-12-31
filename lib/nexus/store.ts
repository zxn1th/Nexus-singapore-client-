import { create } from "zustand";
import { agents, connectors, corePage, initialApproval } from "./seed";
import { NAVIGATE_EVENT, OPEN_CHAT_EVENT } from "./chat-events";
import { workforceService } from "./service";
import type { ActivityEvent, Approval, ApprovalDetails, Execution, ExecutionTimelineEvent, NexusEvent, Panel } from "./types";
import { applyToolInvoking, applyToolResult, mergeAvailableConnectors, settleOpenToolRoutes } from "./tool-routes";
import type { WorkspaceViewModel } from "@/lib/workspaces/types";
import { aiSetupHrefFromEvent } from "@/lib/ai/setup-guide";
import type { AgentDeploymentViewModel } from "@/lib/workspaces/agent-types";
import { errorMessage } from "@/lib/error-message";

interface NexusState {
  accountId: string | null;
  workspaceId: string | null;
  selectedId: string | null;
  panel: Panel;
  execution: Execution | null;
  approval: Approval;
  events: ActivityEvent[];
  conversationId: string | null;
  paletteOpen: boolean;
  workspaceMenuOpen: boolean;
  reducedMotion: boolean;
  quality: "high" | "balanced" | "performance";
  disabledAgents: string[];
  welcomeOpen: boolean;
  notice: string | null;
  liveWorkWindowOpen: boolean;
  setLiveWorkWindowOpen: (open: boolean) => void;
  agentWorkspaceOpen: boolean;
  setAgentWorkspaceOpen: (open: boolean) => void;
  agentWorkspaceMinimized: boolean;
  setAgentWorkspaceMinimized: (min: boolean) => void;
  resultWindowOpen: boolean;
  setResultWindowOpen: (open: boolean) => void;
  resultWindowMinimized: boolean;
  setResultWindowMinimized: (min: boolean) => void;
  lastCompletedResult: Execution | null;
  cancelCurrentExecution: () => void;
  workspaces: WorkspaceViewModel[];
  createWorkspaceOpen: boolean;
  workforce: AgentDeploymentViewModel[];
  workforceStatus: "idle" | "loading" | "ready" | "failed";
  setWorkspaces: (workspaces: WorkspaceViewModel[]) => void;
  setCreateWorkspaceOpen: (open: boolean) => void;
  loadWorkspaces: () => Promise<void>;
  setWorkforce: (workforce: AgentDeploymentViewModel[]) => void;
  loadWorkforce: (workspaceId: string) => Promise<void>;
  enterWorkspace: (id: string | null) => boolean;
  selectNode: (id: string) => void;
  openPanel: (panel: Panel) => void;
  runCommand: (command: string) => Promise<void>;
  decideApproval: (approved: boolean) => void;
  updateApproval: (amount: number, note: string) => void;
  receiveEvent: (event: NexusEvent) => void;
  toggleAgent: (id: string) => void;
  resetDemo: () => void;
}

const LAST_RESULT_CACHE_LIMIT = 256 * 1024;

function resultStorageKey(accountId: string) {
  return `nexus.last-result.${accountId}`;
}

function cacheLastResult(accountId: string | null, result: Execution) {
  if (!accountId || typeof window === "undefined") return;
  const key = resultStorageKey(accountId);
  try {
    const serialized = JSON.stringify(result);
    if (serialized.length <= LAST_RESULT_CACHE_LIMIT) localStorage.setItem(key, serialized);
    else localStorage.removeItem(key);
  } catch {
    // The result remains available in memory when browser storage is unavailable.
  }
}

function readApprovalDetails(data: Record<string, unknown>): ApprovalDetails {
  const { recipient, connectorName, amount, totalAmountSgd, itemizedBreakdown, paymentMethodMasked } = data;
  const breakdown: ApprovalDetails["itemizedBreakdown"] = Array.isArray(itemizedBreakdown)
    ? (itemizedBreakdown as unknown[]).flatMap(row => {
      if (!row || typeof row !== "object" || !("item" in row) || typeof row.item !== "string") return [];
      if (!("amountSgd" in row) || typeof row.amountSgd !== "number" || !Number.isFinite(row.amountSgd)) return [];
      return [{ item: row.item, amountSgd: row.amountSgd }];
    })
    : undefined;
  return {
    recipient: typeof recipient === "string" ? recipient : undefined,
    connectorName: typeof connectorName === "string" ? connectorName : undefined,
    amount: typeof amount === "number" && Number.isFinite(amount) ? amount : undefined,
    totalAmountSgd: typeof totalAmountSgd === "number" && Number.isFinite(totalAmountSgd) ? totalAmountSgd : undefined,
    itemizedBreakdown: breakdown?.length ? breakdown : undefined,
    paymentMethodMasked: typeof paymentMethodMasked === "string" ? paymentMethodMasked : undefined,
  };
}

let workforceRequest = 0;
let currentCommandAbortController: AbortController | null = null;

export const useNexus = create<NexusState>((set, get) => ({
  accountId: null,
  workspaceId: null,
  selectedId: null,
  panel: null,
  execution: null,
  approval: { ...initialApproval, status: "approved" as const },
  events: [],
  conversationId: null,
  paletteOpen: false,
  workspaceMenuOpen: false,
  reducedMotion: false,
  quality: "balanced",
  disabledAgents: [],
  welcomeOpen: false,
  notice: null,
  liveWorkWindowOpen: false,
  setLiveWorkWindowOpen: (open: boolean) => set({ liveWorkWindowOpen: open }),
  agentWorkspaceOpen: false,
  setAgentWorkspaceOpen: (open: boolean) => set({ agentWorkspaceOpen: open }),
  agentWorkspaceMinimized: false,
  setAgentWorkspaceMinimized: (min: boolean) => set({ agentWorkspaceMinimized: min }),
  resultWindowOpen: false,
  setResultWindowOpen: (open: boolean) => set({ resultWindowOpen: open }),
  resultWindowMinimized: false,
  setResultWindowMinimized: (min: boolean) => set({ resultWindowMinimized: min }),
  lastCompletedResult: null,

  cancelCurrentExecution: () => {
    const cur = get().execution;
    if (!cur || !currentCommandAbortController || ["complete", "rejected", "review"].includes(cur.phase)) return;
    currentCommandAbortController.abort();
    currentCommandAbortController = null;
    const cancelledExec: Execution = {
      ...cur,
      phase: "rejected",
      status: "STOP_REQUESTED",
      label: "Stop requested",
      result: "Stop requested. Previously started actions may still complete. Check Runs and Approvals before retrying.",
      toolRoutes: settleOpenToolRoutes(cur.toolRoutes),
      activeEdgeIds: [],
    };
    set({
      execution: cancelledExec,
      agentWorkspaceOpen: false,
      resultWindowOpen: true,
      resultWindowMinimized: false,
      lastCompletedResult: cancelledExec,
      notice: "Stop requested",
    });
  },

  workspaces: [],
  createWorkspaceOpen: false,
  workforce: [],
  workforceStatus: "idle",

  setWorkspaces(workspaces) {
    set({ workspaces });
  },

  setCreateWorkspaceOpen(open) {
    set({ createWorkspaceOpen: open });
  },

  setWorkforce(workforce) {
    ++workforceRequest;
    set({ workforce, workforceStatus: "ready" });
  },

  async loadWorkforce(workspaceId: string) {
    if (get().workspaceId !== workspaceId) return;
    const revision = ++workforceRequest;
    const current = () => get().workspaceId === workspaceId && workforceRequest === revision;
    set({ workforceStatus: "loading" });
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/workforce`);
      if (!res.ok) throw new Error("Workforce is unavailable");
      const data = (await res.json()) as { deployments?: AgentDeploymentViewModel[] };
      if (!Array.isArray(data.deployments)) throw new Error("Invalid agent list");
      if (current()) set({ workforce: data.deployments, workforceStatus: "ready" });
    } catch {
      if (current()) set({ workforceStatus: "failed" });
    }
  },

  async loadWorkspaces() {
    try {
      const res = await fetch("/api/workspaces");
      if (res.ok) {
        const data = (await res.json()) as { workspaces?: WorkspaceViewModel[] };
        if (Array.isArray(data.workspaces) && data.workspaces.length > 0) {
          set({ workspaces: data.workspaces });
        }
      }
    } catch {}
  },

  enterWorkspace(id) {
    const task = get().execution;
    if (task && !["idle", "complete", "rejected"].includes(task.phase)) {
      set({ notice: "Finish the current execution before switching workspace." });
      return false;
    }
    set({
      workspaceId: id,
      workforce: [],
      workforceStatus: "idle",
      lastCompletedResult: null,
      resultWindowOpen: false,
      conversationId: null,
      panel: null,
      selectedId: null,
      workspaceMenuOpen: false,
      execution: null,
      notice: null,
    });
    if (id) {
      void get().loadWorkforce(id);
      const accountId = get().accountId;
      if (accountId && typeof window !== "undefined") {
        try {
          const saved = localStorage.getItem(resultStorageKey(accountId));
          const parsed: Execution | null = saved ? JSON.parse(saved) : null;
          if (parsed?.workspaceId === id && parsed.result) {
            set({ lastCompletedResult: parsed });
          }
        } catch {}
      }
    } else {
      set({ workforce: [] });
    }
    return true;
  },

  selectNode(id) {
    if (id === "core") {
      set({ selectedId: null, panel: null });
      // The big NEXUS circle opens the chat panel (ChatLauncher listens for this).
      if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_CHAT_EVENT));
      return;
    }

    // The plain-English circles each open their page.
    const page = corePage(id);
    if (page) {
      const ws = get().workspaceId;
      if (ws && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: `/app/w/${encodeURIComponent(ws)}/${page}` }));
      return;
    }

    if (get().workspaces.some((w) => w.id === id) || ["personal", "business", "ventures"].includes(id)) {
      if (get().enterWorkspace(id) && typeof window !== "undefined" && get().workspaces.some(w => w.id === id)) {
        window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, { detail: "/app/w/" + encodeURIComponent(id) }));
      }
      return;
    }
    const deployed = get().workforce.find((d) => d.id === id || d.agentKey === id);
    if (deployed) {
      set({ selectedId: deployed.id, panel: "agent" });
      return;
    }
    const entity = agents.find((a) => a.id === id) ?? connectors.find((c) => c.id === id);
    if (entity && entity.workspaceId !== get().workspaceId && !get().enterWorkspace(entity.workspaceId)) return;
    if (id === "approval-finance") {
      get().openPanel("approvals");
      return;
    }
    set({ selectedId: id, panel: agents.some((a) => a.id === id) ? "agent" : "connections" });
  },

  openPanel(panel) {
    if (panel === "result") {
      set({ resultWindowOpen: true, resultWindowMinimized: false, panel: null });
      return;
    }
    if (panel === "approvals") {
      const workspace = get().workspaceId;
      if (typeof window !== "undefined") {
        if (workspace) window.dispatchEvent(new CustomEvent(NAVIGATE_EVENT, {
          detail: `/app/w/${encodeURIComponent(workspace)}/approvals`,
        }));
        else set({ notice: "Choose a workspace to view approvals." });
        return;
      }
      // The offline simulation has one business-only finance proposal.
      if (workspace !== "business") return;
    }
    set({ panel, selectedId: panel === "approvals" ? "finance" : null });
  },

  async runCommand(command: string) {
    if (!command.trim()) return;
    const state = get();
    if (state.execution && !["complete", "rejected", "idle"].includes(state.execution.phase)) {
      set({ notice: "Your current execution is still in progress." });
      return;
    }

    let workspaceId = state.workspaceId;
    if (!workspaceId) {
      if (state.workspaces.length > 0) {
        workspaceId = state.workspaces.find((w) => w.type === "PERSONAL")?.id || state.workspaces[0].id;
        set({ workspaceId });
      } else {
        try {
          const wsRes = await fetch("/api/workspaces");
          if (wsRes.ok) {
            const wsData = (await wsRes.json()) as { workspaces?: WorkspaceViewModel[] };
            if (Array.isArray(wsData.workspaces) && wsData.workspaces.length > 0) {
              set({ workspaces: wsData.workspaces });
              workspaceId = wsData.workspaces.find((w) => w.type === "PERSONAL")?.id || wsData.workspaces[0].id;
              set({ workspaceId });
            }
          }
        } catch {}
      }
    }
    const contextType = workspaceId ? "WORKSPACE" : "GLOBAL";

    const execId = crypto.randomUUID();
    const initialExecution: Execution = {
      id: execId,
      workspaceId: workspaceId || "personal",
      command: command.trim(),
      kind: "attention",
      phase: "routing",
      label: "Receiving your instruction",
      startedAt: new Date().toISOString(),
      agentIds: [],
      activeEdgeIds: ["command:core"],
      result: null,
    };

    const initialEvent: ActivityEvent = {
      id: crypto.randomUUID(),
      workspaceId: workspaceId || "global",
      actor: "You",
      action: command.trim(),
      kind: "task",
      timestamp: initialExecution.startedAt,
    };

    // In headless test / Node environment without browser window:
    if (typeof window === "undefined" || !window.location) {
      const enabled = agents
        .filter((a) => a.workspaceId === (workspaceId ?? "business") && !state.disabledAgents.includes(a.id))
        .map((a) => a.id);
      if (!enabled.length) {
        set({ notice: "Deploy an agent in this workspace before giving an instruction.", panel: "workforce" });
        return;
      }
      let execution: Execution;
      try {
        execution = workforceService.execute(command.trim(), workspaceId ?? "business", enabled, { ...state.approval });
      } catch (error) {
        set({ notice: error instanceof Error ? error.message : "No agent is available for this instruction.", panel: "workforce" });
        return;
      }
      set({ execution, workspaceId: workspaceId ?? "business", panel: null, selectedId: null, notice: null, events: [initialEvent, ...state.events] });
      return;
    }

    if (currentCommandAbortController) {
      try {
        currentCommandAbortController.abort();
      } catch {}
    }
    const controller = new AbortController();
    currentCommandAbortController = controller;
    const stillCurrent = () => !controller.signal.aborted && get().execution?.id === execId;

    set({
      execution: initialExecution,
      panel: null,
      agentWorkspaceOpen: true,
      agentWorkspaceMinimized: false,
      resultWindowOpen: false,
      liveWorkWindowOpen: false,
    });

    try {
      const res = await fetch("/api/nexus/command?stream=true", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        signal: controller.signal,
        body: JSON.stringify({
          contextType,
          workspaceId: workspaceId || undefined,
          conversationId: state.conversationId || undefined,
          message: command.trim(),
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || "Command execution failed");
      }

      if (!res.body) {
        throw new Error("No response stream received from NEXUS server");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (!stillCurrent()) {
          await reader.cancel();
          return;
        }
        buffer += done ? decoder.decode() + "\n\n" : decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n\r?\n/);
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const event = JSON.parse(jsonStr);
            const currentExec = get().execution;
            if (!currentExec || !stillCurrent()) return;

            if (event.type === "command.received") {
              set({
                execution: {
                  ...currentExec,
                  phase: "routing",
                  label: "Instruction received by NEXUS Core",
                  activeEdgeIds: ["command:core"],
                },
              });
            } else if (event.type === "router.started") {
              set({
                execution: {
                  ...currentExec,
                  phase: "routing",
                  label: "Analyzing command and workforce capabilities",
                  activeEdgeIds: ["command:core"],
                },
              });
            } else if (event.type === "router.completed") {
              set({
                execution: {
                  ...currentExec,
                  label: event.message || "Workforce route determined",
                },
              });
            } else if (event.type === "agent.selected" || event.type === "agent.started") {
              const rawKey = event.agentKey || event.agentDeploymentId || "";
              const normKey = rawKey.toLowerCase().replace(/_/g, "-");
              const newAgentIds = Array.from(new Set([...currentExec.agentIds, normKey, rawKey]));
              const newEdgeIds = Array.from(new Set([...currentExec.activeEdgeIds, `core:${normKey}`]));
              const agentName = event.agentName || "Specialist Agent";

              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: "Specialist Activation",
                message: `${agentName} mobilized for operational task`,
                status: "RUNNING",
              };

              set({
                execution: {
                  ...currentExec,
                  phase: "executing",
                  status: "RUNNING",
                  label: `Agent ${agentName} executing...`,
                  agentIds: newAgentIds,
                  activeEdgeIds: newEdgeIds,
                  specialistName: agentName,
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
                selectedId: normKey,
              });
            } else if (event.type === "agent.tools.resolved") {
              set({
                execution: {
                  ...currentExec,
                  availableConnectors: mergeAvailableConnectors(
                    currentExec.availableConnectors,
                    event.payload?.connectors
                  ),
                },
              });
            } else if (event.type === "tool.invoking") {
              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: "Tool Call Dispatch",
                message: `Invoking ${event.toolKey} via ${event.connectorName}`,
                status: "RUNNING",
                toolKey: event.toolKey,
                connectorName: event.connectorName,
                actionRoute: event.actionRoute,
              };

              set({
                execution: {
                  ...currentExec,
                  toolRoutes: applyToolInvoking(currentExec.toolRoutes || [], event),
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "tool.executed" || event.type === "tool.failed") {
              const failed = event.type === "tool.failed";
              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: failed ? "Tool Call Failed" : "Tool Result Received",
                message:
                  event.message ||
                  (failed
                    ? `Tool ${event.toolKey} failed`
                    : `Tool ${event.toolKey} executed successfully (${event.durationMs}ms)`),
                status: failed ? "FAILED" : "SUCCEEDED",
                toolKey: event.toolKey,
                connectorName: event.connectorName,
                durationMs: event.durationMs,
              };

              set({
                execution: {
                  ...currentExec,
                  toolRoutes: applyToolResult(currentExec.toolRoutes || [], event, failed ? "failed" : "succeeded"),
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "verification.started") {
              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: "Artifact Verification",
                message: event.message || "Validating output against platform completion criteria",
                status: "RUNNING",
              };

              set({
                execution: {
                  ...currentExec,
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "verification.completed") {
              const raw: unknown = event.payload?.checks;
              const checks: string[] = Array.isArray(raw) ? raw.flatMap(check => {
                if (typeof check === "string") return [check];
                if (typeof check?.name !== "string" || !["PASS", "FAIL"].includes(check.status)) return [];
                return [check.status + " · " + check.name];
              }) : [];
              const verified = event.payload?.verified === true && checks.length > 0 && !checks.some(check => check.startsWith("FAIL · "));
              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: verified ? "Checks passed" : "Verification incomplete",
                message: checks.join(", ") || "No checks reported",
                status: verified ? "SUCCEEDED" : "FAILED",
              };
              set({
                execution: {
                  ...currentExec,
                  verification: { verified, checks },
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "artifact.generated") {
              const newArtifact = event.artifact;
              if (!newArtifact) continue;
              const existingArtifacts = currentExec.artifacts || [];
              const updatedArtifacts = existingArtifacts.some((artifact) => artifact.name === newArtifact.name)
                ? existingArtifacts
                : [...existingArtifacts, { ...newArtifact, content: newArtifact.content ?? "" }];

              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: "Deliverable Ready",
                message: `Generated deliverable: ${newArtifact?.name} (${newArtifact?.type || "Document"})`,
                status: "COMPLETED",
              };

              set({
                execution: {
                  ...currentExec,
                  artifacts: updatedArtifacts,
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "approval.requested") {
              // Only a real queued PendingAction gets Approve / Cancel buttons; never a made-up id.
              const ticket = event.ticket as
                | { pendingActionId?: unknown; summary?: string; riskLevel?: string; details?: Record<string, unknown> }
                | undefined;
              const pendingActionId = typeof ticket?.pendingActionId === "string" ? ticket.pendingActionId : null;
              const timelineEvent: ExecutionTimelineEvent = {
                id: crypto.randomUUID(),
                timestamp: event.timestamp || new Date().toISOString(),
                stage: "Owner Approval Required",
                message: `Suspended for human authorization: ${event.message || "Action requires approval"}`,
                status: "APPROVAL_REQUIRED",
              };

              set({
                execution: {
                  ...currentExec,
                  phase: "review",
                  status: "NEEDS_APPROVAL",
                  label: "Awaiting Owner Approval",
                  pendingApproval: pendingActionId
                    ? {
                        pendingActionId,
                        summary: ticket?.summary || event.message || "High-impact external action",
                        riskLevel: ticket?.riskLevel || event.riskLevel || "APPROVAL",
                        details: readApprovalDetails(ticket?.details || event.payload || {}),
                      }
                    : currentExec.pendingApproval || null,
                  timeline: [...(currentExec.timeline || []), timelineEvent],
                },
              });
            } else if (event.type === "agent.completed") {
              set({
                execution: {
                  ...currentExec,
                  phase: "returning",
                  label: `Agent ${event.agentName || "specialist"} work completed`,
                },
              });
            } else if (event.type === "synthesis.started") {
              set({
                execution: {
                  ...currentExec,
                  phase: "returning",
                  label: "Synthesizing workforce deliverables...",
                },
              });
            } else if (event.type === "command.result") {
              const resData = event.result?.result;
              if (typeof resData?.status !== "string") continue;
              const failed = ["FAILED", "CANCELLED", "BLOCKED"].includes(event.result.status) ||
                ["FAILED", "CANCELLED", "BLOCKED", "AI_NOT_CONFIGURED"].includes(resData.status);
              let finalContent = resData.content || resData.summary || (failed ? "The command did not complete." : "Command completed.");
              let finalLabel = resData?.summary || "Work completed";

              try {
                const jsonMatch = finalContent.match(/```json\s*([\s\S]*?)\s*```/) || finalContent.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                  const parsed = JSON.parse(jsonMatch[1] || jsonMatch[0]);
                  if (parsed && typeof parsed === "object") {
                    if (typeof parsed.content === "string") {
                      finalContent = parsed.content;
                    }
                    if (typeof parsed.summary === "string" && (!finalLabel || finalLabel === "Work completed" || finalLabel.includes("No suitable active agent"))) {
                      finalLabel = parsed.summary;
                    }
                  }
                }
              } catch {}

              const convId = event.result?.conversationId || get().conversationId;

              const logEvent: ActivityEvent = {
                id: crypto.randomUUID(),
                timestamp: new Date().toISOString(),
                workspaceId: currentExec.workspaceId,
                actor: resData?.handledBy && resData.handledBy.length > 0 ? resData.handledBy.join(" + ") : "NEXUS Core",
                action: finalLabel,
                kind: "task",
              };

              // Honour the agent's own verdict: a FAILED result must not be shown as
              // "COMPLETED & VERIFIED" just because the command stream finished cleanly.
              // No AI connected: show the plain message with a "Set up AI" button instead of
              // jumping straight to AI Setup, so the user knows why nothing happened.
              const aiSetupHref = aiSetupHrefFromEvent(event, currentExec.workspaceId);
              const reviewing = Boolean(currentExec.pendingApproval?.pendingActionId);
              const resultFailed = failed && !reviewing;
              const resultStatus: NonNullable<Execution["status"]> = reviewing ? "NEEDS_APPROVAL"
                : resData.status === "CANCELLED" ? "CANCELLED"
                : resultFailed ? "FAILED"
                : ["NEEDS_INFORMATION", "REQUIRES_CONNECTOR", "PREPARED_ACTION", "CAPABILITY_MISMATCH", "COMPLETED"].includes(resData.status)
                  ? resData.status : "BLOCKED";

              const finalExec: Execution = {
                ...currentExec,
                phase: reviewing ? "review" : resultFailed ? "rejected" : "complete",
                status: resultStatus,
                toolRoutes: settleOpenToolRoutes(currentExec.toolRoutes),
                label: reviewing ? "Awaiting approval" : finalLabel === "Work completed" && resultStatus !== "COMPLETED"
                  ? resultStatus.replaceAll("_", " ") : finalLabel,
                activeEdgeIds: [],
                result: finalContent,
                artifacts: resData?.artifacts || currentExec.artifacts || [],
                // Keep a link set by an earlier command.failed for this command.
                aiSetupHref: aiSetupHref || currentExec.aiSetupHref || null,
              };

              set({
                conversationId: convId,
                execution: finalExec,
                events: [logEvent, ...get().events].slice(0, 100),
                panel: null,
                agentWorkspaceOpen: reviewing,
                resultWindowOpen: !reviewing,
                resultWindowMinimized: false,
                lastCompletedResult: reviewing ? get().lastCompletedResult : finalExec,
              });

              if (!reviewing) cacheLastResult(state.accountId, finalExec);

              if (!resultFailed && !reviewing && typeof resData.navigationRoute === "string" && resData.navigationRoute.startsWith("/app/") && !finalExec.aiSetupHref) {
                window.location.href = resData.navigationRoute;
              }
            } else if (event.type === "command.failed") {
              // With no AI connected the stream sends command.failed first, then command.result;
              // either one sets the setup link and neither may wipe it.
              const failedSetupHref = aiSetupHrefFromEvent(event, currentExec.workspaceId);
              const failedExec: Execution = {
                ...currentExec,
                phase: "rejected",
                status: "FAILED",
                label: failedSetupHref ? "Connect an AI first" : "Execution failed",
                activeEdgeIds: [],
                toolRoutes: settleOpenToolRoutes(currentExec.toolRoutes),
                result:
                  event.error ||
                  (failedSetupHref ? event.message : undefined) ||
                  "The instruction could not be completed.",
                aiSetupHref: failedSetupHref || currentExec.aiSetupHref || null,
              };
              set({
                execution: failedExec,
                panel: null,
                agentWorkspaceOpen: false,
                resultWindowOpen: true,
                resultWindowMinimized: false,
                lastCompletedResult: failedExec,
                notice: event.error || "Execution failed",
              });
              cacheLastResult(state.accountId, failedExec);
            }
          } catch {
            // A malformed progress event cannot stand in for a terminal result.
            console.warn("[NEXUS SSE] Invalid command event");
          }
        }
        if (done) break;
      }
      if (stillCurrent() && !get().execution!.pendingApproval && !["complete", "rejected"].includes(get().execution!.phase)) {
        throw new Error("The connection closed before a result arrived. Check run history before retrying.");
      }
    } catch (err) {
      if (!stillCurrent()) return;
      const active = get().execution!;
      if (active.pendingApproval || ["complete", "rejected"].includes(active.phase)) return;
      const errExec: Execution = {
        ...active,
        phase: "rejected",
        status: "FAILED",
        label: "Execution error",
        activeEdgeIds: [],
        toolRoutes: settleOpenToolRoutes(active.toolRoutes),
        result: errorMessage(err, "A network or server error occurred."),
      };
      set({
        notice: errExec.result,
        execution: errExec,
        agentWorkspaceOpen: false,
        resultWindowOpen: true,
        resultWindowMinimized: false,
        lastCompletedResult: errExec,
      });
    } finally {
      if (currentCommandAbortController === controller) currentCommandAbortController = null;
    }
  },

  decideApproval(approved) {
    const state = get();
    if (state.approval.status !== "pending") return;
    if (approved && state.disabledAgents.includes("finance")) {
      set({ notice: "Deploy Finance before executing its proposal." });
      return;
    }
    let execution = state.execution;
    if (execution && execution.phase !== "review" && !["complete", "rejected"].includes(execution.phase)) {
      set({ notice: "The active execution will reach the approval checkpoint shortly." });
      return;
    }
    if (!execution || ["complete", "rejected"].includes(execution.phase)) {
      execution = {
        id: crypto.randomUUID(),
        workspaceId: "business",
        command: "Review supplier payment proposal",
        kind: "attention",
        phase: "review",
        label: "Review proposal",
        startedAt: new Date().toISOString(),
        agentIds: ["finance"],
        activeEdgeIds: ["finance:xero"],
        result: null,
      };
    }
    set({
      workspaceId: "business",
      execution,
      approval: { ...state.approval, status: approved ? "approved" : "rejected" },
      panel: null,
      selectedId: null,
    });
    workforceService.decide(execution, approved, { ...state.approval, status: approved ? "approved" : "rejected" });
  },

  updateApproval(amount, note) {
    const state = get();
    if (state.approval.status !== "pending") return;
    set({
      approval: { ...state.approval, amount, note },
      events: [
        {
          id: crypto.randomUUID(),
          workspaceId: "business",
          actor: "You",
          action: "Edited supplier payment proposal",
          kind: "approval",
          timestamp: new Date().toISOString(),
        },
        ...state.events,
      ],
      notice: "Proposal updated. Review it before approving.",
    });
  },

  receiveEvent(event) {
    const state = get();
    if (!state.execution || event.executionId !== state.execution.id || event.workspaceId !== state.execution.workspaceId) return;
    const log: ActivityEvent = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      workspaceId: event.workspaceId,
      actor: ["approval.approved", "approval.rejected"].includes(event.type)
        ? "You"
        : event.type.includes("approval")
        ? "Finance"
        : "NEXUS",
      action: event.label,
      kind: event.type.includes("connector") ? "connector" : event.type.includes("approval") ? "approval" : "task",
    };
    set({
      execution: {
        ...state.execution,
        phase: event.phase,
        label: event.label,
        activeEdgeIds: event.activeEdgeIds,
        result: event.result ?? null,
        artifacts: event.artifacts ?? state.execution.artifacts,
      },
      panel: event.phase === "review" ? "approvals" : ["complete", "rejected"].includes(event.phase) ? "result" : state.panel,
      selectedId: event.phase === "review" ? "finance" : state.selectedId,
      events: [log, ...state.events].slice(0, 100),
    });
  },

  toggleAgent(id) {
    const state = get();
    if (state.execution && !["complete", "rejected"].includes(state.execution.phase)) {
      set({ notice: "Agents cannot be changed during an active execution." });
      return;
    }
    set({
      disabledAgents: state.disabledAgents.includes(id)
        ? state.disabledAgents.filter((a) => a !== id)
        : [...state.disabledAgents, id],
    });
  },

  resetDemo() {
    workforceService.cancel();
    currentCommandAbortController?.abort();
    currentCommandAbortController = null;
    set({
      accountId: null,
      workspaceId: null,
      lastCompletedResult: null,
      resultWindowOpen: false,
      workspaces: [],
      workforce: [],
      conversationId: null,
      selectedId: null,
      panel: null,
      execution: null,
      approval: { ...initialApproval, status: "approved" },
      workspaceMenuOpen: false,
      paletteOpen: false,
      createWorkspaceOpen: false,
      events: [],
      disabledAgents: [],
      notice: null,
      welcomeOpen: false,
    });
  },
}));
