export type Vec3 = [number, number, number];
export type NodeType = "nexus_core" | "owner" | "workspace" | "agent" | "connector" | "approval" | "co_core";
export type Status = "idle" | "active" | "waiting" | "completed" | "disconnected" | "restricted";
export type Panel = "agent" | "approvals" | "connections" | "integrations" | "activity" | "settings" | "result" | "workforce" | "memory" | null;
export type Phase = "idle" | "routing" | "retrieving" | "review" | "executing" | "returning" | "complete" | "rejected";
export interface NeuralNode { id: string; type: NodeType; workspaceId: string | null; label: string; position: Vec3; status: Status; priority: number; metadata?: Record<string, string>; }
export interface NeuralEdge { id: string; sourceId: string; targetId: string; type: "workspace" | "agent_route" | "connector" | "execution" | "approval"; direction: "forward" | "return"; status: Status; activityLevel: number; pulseSpeed: number; priority: number; }
export interface Workspace { id: string; name: string; shortName: string; kind: "personal" | "business"; description: string; position: Vec3; }
export interface Agent { id: string; workspaceId: string; name: string; role: string; capability: string; connectorIds: string[]; position: Vec3; status: Status; activity: string; }
export interface Connector { id: string; workspaceId: string; name: string; shortName: string; category: string; permission: string; agentId: string; position: Vec3; status: Status; support: "Simulated" | "Import only" | "Under review"; }
export interface Approval { id: string; workspaceId: string; agentId: string; connectorId: string; title: string; amount: number; currency: "SGD"; recipient: string; reason: string; status: "pending" | "approved" | "rejected"; note: string; }
export interface Artifact { name: string; content: string; type?: string; sizeBytes?: number; url?: string; verified?: boolean; }
export interface ExecutionTimelineEvent {
  id: string;
  timestamp: string;
  stage: string;
  message: string;
  status: "PENDING" | "RUNNING" | "APPROVAL_REQUIRED" | "SUCCEEDED" | "FAILED" | "COMPLETED";
  toolKey?: string;
  connectorName?: string;
  actionRoute?: string;
  durationMs?: number;
}
export interface ToolRouteItem {
  toolKey: string;
  connectorName: string;
  actionRoute: string;
  toolCallId?: string;
  connectorKey?: string;
  agentName?: string;
  /** Absent on routes from older event streams; treat as succeeded once durationMs is set */
  status?: "running" | "succeeded" | "failed";
  durationMs?: number;
  message?: string;
  riskLevel?: string;
  data?: unknown;
}
export interface AvailableConnector {
  key: string;
  name: string;
  isPublic: boolean;
  toolCount: number;
}
export interface ApprovalDetails {
  recipient?: string;
  connectorName?: string;
  amount?: number;
  totalAmountSgd?: number;
  itemizedBreakdown?: Array<{ item: string; amountSgd: number }>;
  paymentMethodMasked?: string;
}
export interface Execution {
  id: string;
  runId?: string;
  workspaceId: string;
  command: string;
  kind: "attention" | "sales" | "launch" | "personal" | "travel";
  phase: Phase;
  status?: "RUNNING" | "NEEDS_APPROVAL" | "VERIFIED" | "COMPLETED" | "FAILED" | "BLOCKED" | "CANCELLED" | "STOP_REQUESTED" | "REVIEW_REQUIRED" | "NEEDS_INFORMATION" | "REQUIRES_CONNECTOR" | "PREPARED_ACTION" | "CAPABILITY_MISMATCH";
  label: string;
  startedAt: string;
  agentIds: string[];
  activeEdgeIds: string[];
  result: string | null;
  artifacts?: Artifact[];
  /** Set when the command stopped because no AI is connected: where the "Set up AI" guide lives. */
  aiSetupHref?: string | null;
  specialistName?: string;
  specialistRole?: string;
  timeline?: ExecutionTimelineEvent[];
  toolRoutes?: ToolRouteItem[];
  /** Connectors the running agents may call, reported by the backend once tools are resolved */
  availableConnectors?: AvailableConnector[];
  verification?: {
    verified: boolean;
    checks: string[];
  };
  /** The persisted PendingAction this command queued; decided via /api/workspaces/:id/approvals/:actionId. */
  pendingApproval?: {
    pendingActionId: string;
    summary: string;
    riskLevel: string;
    details: ApprovalDetails;
  } | null;
}
export interface ActivityEvent { id: string; timestamp: string; workspaceId: string; actor: string; action: string; kind: "task" | "agent" | "connector" | "approval"; }
export interface NexusEvent { type: "task.started" | "agent.started" | "connector.sync.started" | "approval.requested" | "approval.approved" | "approval.rejected" | "agent.completed" | "task.completed"; executionId: string; workspaceId: string; phase: Phase; label: string; activeEdgeIds: string[]; agentIds: string[]; result?: string; artifacts?: Artifact[]; }
/** Replace this adapter with a server transport; the scene consumes the same events. */
export interface WorkforceService { subscribe(listener: (event: NexusEvent) => void): () => void; execute(command: string, workspaceId: string, agentIds: string[], approval: Approval): Execution; decide(execution: Execution, approved: boolean, approval: Approval): void; cancel(): void; }
