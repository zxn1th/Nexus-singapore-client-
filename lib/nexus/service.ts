import type { Approval, Execution, NexusEvent, WorkforceService } from "./types";
import { agents, connectors } from "./seed";
import { money } from "./format";
import { prepareArtifacts } from "./artifacts";

/** Deterministic demo transport. Emits the same envelope as a future SSE adapter. */
class DemoWorkforceService implements WorkforceService {
  private listeners = new Set<(event: NexusEvent) => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];

  subscribe(listener: (event: NexusEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: NexusEvent) {
    this.listeners.forEach((listener) => listener(event));
  }

  private later(ms: number, event: NexusEvent) {
    this.timers.push(setTimeout(() => this.emit(event), ms));
  }

  cancel() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  execute(command: string, workspaceId: string, enabledAgents: string[], approval: Approval): Execution {
    this.cancel();
    const kind =
      workspaceId === "personal"
        ? /trip|travel|tokyo|flight/i.test(command)
          ? "travel"
          : "personal"
        : /lead|follow.up|sales/i.test(command)
        ? "sales"
        : /launch|campaign/i.test(command)
        ? "launch"
        : "attention";
    const desired =
      kind === "sales"
        ? ["sales"]
        : kind === "launch"
        ? ["marketing", "operations", "finance"]
        : kind === "travel"
        ? ["travel", "daily-life"]
        : agents.filter((a) => a.workspaceId === workspaceId).map((a) => a.id);
    const agentIds = desired.filter((id) => enabledAgents.includes(id));
    if (!agentIds.length || (kind === "travel" && !agentIds.includes("travel"))) {
      throw new Error(
        kind === "sales"
          ? "Deploy the Sales agent to prepare lead follow-ups."
          : kind === "travel"
          ? "Deploy Travel Planning to prepare an itinerary."
          : "Deploy a relevant agent to run this workflow."
      );
    }
    const execution: Execution = {
      id: crypto.randomUUID(),
      workspaceId,
      command,
      kind,
      phase: "routing",
      label: "Receiving your instruction",
      startedAt: new Date().toISOString(),
      agentIds,
      activeEdgeIds: ["command:core"],
      result: null,
    };
    const base = { executionId: execution.id, workspaceId, agentIds };
    this.later(1200, {
      ...base,
      type: "agent.started",
      phase: "routing",
      label: "Routing to your workforce",
      activeEdgeIds: agentIds.map((id) => `core:${id}`),
    });
    this.later(3800, {
      ...base,
      type: "connector.sync.started",
      phase: "retrieving",
      label: "Retrieving authorised sample records",
      activeEdgeIds: connectors.filter((c) => agentIds.includes(c.agentId)).map((c) => `${c.agentId}:${c.id}`),
    });
    this.later(6300, {
      ...base,
      type: "agent.completed",
      phase: "returning",
      label: "Bringing your priorities together",
      activeEdgeIds: agentIds.map((id) => `core:${id}`),
    });
    if (approval.status === "pending" && agentIds.includes("finance")) {
      this.later(8500, {
        ...base,
        type: "approval.requested",
        phase: "review",
        label: "One proposal needs your approval",
        activeEdgeIds: ["finance:xero"],
      });
    } else {
      const result =
        kind === "sales"
          ? "Six follow-up drafts are prepared from sample lead records. Review the drafts before connecting a live sending service."
          : kind === "travel"
          ? "Your Singapore–Tokyo itinerary draft is ready. Travel documents and calendar context stayed inside your personal workspace. No bookings were made."
          : kind === "personal"
          ? "Your sample weekly agenda and expense summary are ready. Personal records stayed inside your personal workspace."
          : kind === "launch"
          ? "The Q4 campaign outline and operations brief are prepared from sample records. Your approved financial context is included."
          : "Your attention brief is ready. Operations and Marketing have prepared their summaries; your sample business records have been reviewed.";
      this.later(8500, {
        ...base,
        type: "task.completed",
        phase: "complete",
        label: "Your brief is ready",
        activeEdgeIds: [],
        result: ["attention", "launch", "personal"].includes(kind)
          ? "Your sample workspace brief is ready. Contributions from the participating agents are attached below."
          : result,
        artifacts: prepareArtifacts(kind, approval, agentIds),
      });
    }
    return execution;
  }

  decide(execution: Execution, approved: boolean, approval: Approval) {
    this.cancel();
    const base = { executionId: execution.id, workspaceId: execution.workspaceId, agentIds: ["finance"] };
    if (!approved) {
      this.emit({
        ...base,
        type: "approval.rejected",
        phase: "rejected",
        label: "Proposal rejected",
        activeEdgeIds: [],
        result:
          "The payment proposal was rejected. No external action was taken. Your decision is recorded in the demo activity log.",
      });
      return;
    }
    this.emit({
      ...base,
      type: "approval.approved",
      phase: "executing",
      label: "Recording the approved proposal",
      activeEdgeIds: ["finance:xero"],
    });
    this.later(2700, {
      ...base,
      type: "agent.completed",
      phase: "returning",
      label: "Returning the completed record",
      activeEdgeIds: ["core:finance"],
    });
    this.later(4900, {
      ...base,
      type: "task.completed",
      phase: "complete",
      label: "Proposal recorded",
      activeEdgeIds: [],
      result: `The approved ${money(
        approval.amount
      )} proposal for Meridian Studio has been recorded in the simulated accounting service. No money was transferred. Your workforce has returned to standby.`,
      artifacts: prepareArtifacts(execution.kind, approval, execution.agentIds),
    });
  }
}

export const workforceService: WorkforceService = new DemoWorkforceService();

