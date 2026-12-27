import type { ToolExecutionEvent } from "@/lib/ai/tools/executor";
import {
  connectorForTool,
  resolveToolKey,
  summarizeConnectorsForTools,
} from "@/lib/nexus/connectors/tool-connector-map";
import type { NexusEventType, NexusLifecycleEvent } from "../events/types";

/** Tool outputs larger than this are not streamed to the client; the panel still shows the call. */
const MAX_STREAMED_OUTPUT_CHARS = 50_000;

type Emit = (type: NexusEventType, extra: Partial<NexusLifecycleEvent>) => void;

export interface ToolActivityHooks {
  onToolsResolved: (toolKeys: string[]) => void;
  onToolEvent: (event: ToolExecutionEvent) => void;
}

function boundedOutput(data: unknown): unknown {
  try {
    const json = JSON.stringify(data);
    return json !== undefined && json.length <= MAX_STREAMED_OUTPUT_CHARS ? data : undefined;
  } catch {
    return undefined;
  }
}

/** One-line description of a tool's output, e.g. "offers: 12 items". */
export function describeToolOutput(data: unknown): string {
  if (Array.isArray(data)) return `Returned ${data.length} item${data.length === 1 ? "" : "s"}`;
  if (data && typeof data === "object") {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (Array.isArray(value)) return `${key}: ${value.length} item${value.length === 1 ? "" : "s"}`;
    }
    return "Returned data";
  }
  if (typeof data === "string") return data.length > 140 ? `${data.slice(0, 140)}…` : data;
  return "Completed";
}

/**
 * A connector tool that needs the user's OK returns APPROVAL_REQUIRED with the id of the
 * PendingAction it queued (see connectorService.queueForApproval and the tool bridge).
 */
export function queuedApprovalFrom(data: unknown): { pendingActionId: string; summary: string } | null {
  type Queued = { pendingActionId?: unknown; summary?: unknown };
  const out = data as { status?: string; message?: Queued; preparedPayload?: Queued } | undefined;
  if (out?.status !== "APPROVAL_REQUIRED") return null;
  const pendingActionId = out.preparedPayload?.pendingActionId || out.message?.pendingActionId;
  if (typeof pendingActionId !== "string" || !pendingActionId) return null;
  const summary = typeof out.message?.summary === "string" ? out.message.summary : "Action waiting for your approval";
  return { pendingActionId, summary };
}

function describeToolError(data: unknown): string {
  const err = data as { code?: string; message?: string } | undefined;
  return err?.message || err?.code || "Tool call failed";
}

/**
 * Bridges a specialist's tool loop to the command's lifecycle stream: reports the
 * connectors the agent may call, then each real tool call as invoking → executed/failed.
 */
export function createToolActivityHooks(params: {
  emit: Emit;
  commandId: string;
  agentDeploymentId: string;
  agentKey: string;
  agentName: string;
}): ToolActivityHooks {
  const { emit, commandId, agentDeploymentId, agentKey, agentName } = params;
  const agentFields = { commandId, agentDeploymentId, agentKey, agentName };
  // Team specialists run several sub-agents on the same hooks, so keep the union of their tool lists.
  const allowedToolKeys = new Set<string>();

  return {
    onToolsResolved(toolKeys) {
      for (const key of toolKeys) allowedToolKeys.add(key);
      emit("agent.tools.resolved", {
        ...agentFields,
        payload: { connectors: summarizeConnectorsForTools(toolKeys) },
      });
    },

    onToolEvent(event) {
      if (event.type === "tool.started") return;
      const toolKey = resolveToolKey(event.toolKey, Array.from(allowedToolKeys));
      const connector = connectorForTool(toolKey);
      const base = {
        ...agentFields,
        toolKey,
        connectorName: connector.name,
        actionRoute: `NexusBot → ${agentName} → ${connector.name} → ${toolKey}`,
      };

      if (event.type === "tool.requested") {
        emit("tool.invoking", {
          ...base,
          payload: { toolCallId: event.toolCallId, connectorKey: connector.key },
        });
      } else if (event.type === "tool.completed") {
        emit("tool.executed", {
          ...base,
          durationMs: event.durationMs,
          message: describeToolOutput(event.data),
          payload: { toolCallId: event.toolCallId, connectorKey: connector.key, success: true, output: boundedOutput(event.data) },
        });
        const queued = queuedApprovalFrom(event.data);
        if (queued) {
          emit("approval.requested", {
            ...base,
            message: queued.summary,
            ticket: { ...queued, riskLevel: "APPROVAL", details: { toolKey, connectorName: connector.name } },
          });
        }
      } else {
        emit("tool.failed", {
          ...base,
          durationMs: event.durationMs,
          message: describeToolError(event.data),
          payload: { toolCallId: event.toolCallId, connectorKey: connector.key, success: false },
        });
      }
    },
  };
}
