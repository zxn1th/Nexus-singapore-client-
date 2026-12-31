/**
 * Real NEXUS Backend Lifecycle Events (Section 2, 3, 35 & 38)
 * These reflect actual backend execution stages and are emitted via SSE
 * to drive the NexusBot Live Execution Panel and 3D neural scene in real time.
 */

export type NexusEventType =
  | "command.received"
  | "router.started"
  | "router.completed"
  | "agent.selected"
  | "agent.started"
  | "agent.completed"
  | "agent.waiting"
  | "agent.failed"
  | "agent.tools.resolved"
  | "tool.invoking"
  | "tool.executed"
  | "tool.failed"
  | "approval.requested"
  | "approval.resolved"
  | "verification.started"
  | "verification.completed"
  | "artifact.generated"
  | "synthesis.started"
  | "command.completed"
  | "command.waiting"
  | "command.failed";

export interface NexusLifecycleEvent {
  type: NexusEventType;
  commandId: string;
  workspaceId: string | null;
  agentDeploymentId?: string;
  agentKey?: string;
  agentName?: string;
  toolKey?: string;
  connectorName?: string;
  riskLevel?: string;
  actionRoute?: string;
  timestamp: string;
  message?: string;
  durationMs?: number;
  payload?: Record<string, unknown>;
  ticket?: Record<string, unknown>;
  artifact?: {
    name: string;
    content?: string;
    type: string;
    sizeBytes?: number;
    url?: string;
    verified?: boolean;
  };
}
