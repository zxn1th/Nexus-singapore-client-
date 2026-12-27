import type { AvailableConnector, ToolRouteItem } from "./types";

/** The subset of a lifecycle SSE event the tool reducers read. */
export interface ToolStreamEvent {
  toolKey?: string;
  connectorName?: string;
  actionRoute?: string;
  agentName?: string;
  riskLevel?: string;
  durationMs?: number;
  message?: string;
  payload?: {
    toolCallId?: string;
    connectorKey?: string;
    output?: unknown;
    [key: string]: unknown;
  };
}

export type ToolRouteStatus = "running" | "succeeded" | "failed";

export function toolRouteStatus(route: ToolRouteItem): ToolRouteStatus {
  if (route.status) return route.status;
  return route.durationMs !== undefined ? "succeeded" : "running";
}

export function applyToolInvoking(routes: ToolRouteItem[], event: ToolStreamEvent): ToolRouteItem[] {
  const route: ToolRouteItem = {
    toolKey: event.toolKey || "tool.invoke",
    connectorName: event.connectorName || "Integration Adapter",
    actionRoute: event.actionRoute || "NexusBot → Specialist → Tool",
    toolCallId: event.payload?.toolCallId,
    connectorKey: event.payload?.connectorKey,
    agentName: event.agentName,
    riskLevel: event.riskLevel,
    status: "running",
  };
  return [...routes, route];
}

/**
 * Settle the route a result belongs to: by toolCallId when the backend sends one,
 * otherwise the oldest still-running call of the same tool.
 */
export function applyToolResult(
  routes: ToolRouteItem[],
  event: ToolStreamEvent,
  status: "succeeded" | "failed"
): ToolRouteItem[] {
  const callId = event.payload?.toolCallId;
  // Text-extracted call ids are timestamp based and can repeat across parallel
  // sub-agents, so prefer a call that is still running.
  let index = callId
    ? routes.findIndex((r) => r.toolCallId === callId && toolRouteStatus(r) === "running")
    : -1;
  if (index === -1 && callId) index = routes.findIndex((r) => r.toolCallId === callId);
  if (index === -1) {
    index = routes.findIndex((r) => r.toolKey === event.toolKey && toolRouteStatus(r) === "running");
  }

  const settled = (route: ToolRouteItem): ToolRouteItem => ({
    ...route,
    status,
    durationMs: event.durationMs,
    message: event.message,
    data: status === "succeeded" ? event.payload?.output ?? route.data : route.data,
  });

  if (index === -1) {
    // Result without a matching invoke (e.g. stream joined late): still show it.
    return [...routes, settled(applyToolInvoking([], event)[0])];
  }
  return routes.map((r, i) => (i === index ? settled(r) : r));
}

/** Mark calls still running when the run ends as failed: no result will arrive for them. */
export function settleOpenToolRoutes(routes: ToolRouteItem[] | undefined): ToolRouteItem[] | undefined {
  if (!routes?.some((r) => toolRouteStatus(r) === "running")) return routes;
  return routes.map((r) =>
    toolRouteStatus(r) === "running"
      ? { ...r, status: "failed" as const, message: r.message || "No result received before the run ended" }
      : r
  );
}

/** True when at least one tool call in the run returned successfully. */
export function hasSucceededToolCall(routes: ToolRouteItem[] | undefined): boolean {
  return Boolean(routes?.some((r) => toolRouteStatus(r) === "succeeded"));
}

/** Only absolute http(s) URLs from tool output are safe to link or parse. */
export function safeHttpUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

export function mergeAvailableConnectors(
  existing: AvailableConnector[] | undefined,
  incoming: AvailableConnector[] | undefined
): AvailableConnector[] {
  const byKey = new Map<string, AvailableConnector>();
  for (const c of existing || []) byKey.set(c.key, c);
  for (const c of incoming || []) {
    if (!c || typeof c.key !== "string" || typeof c.name !== "string") continue;
    const prev = byKey.get(c.key);
    byKey.set(c.key, prev ? { ...prev, toolCount: Math.max(prev.toolCount, c.toolCount || 0) } : c);
  }
  return Array.from(byKey.values());
}

export interface ConnectorChip {
  key: string;
  name: string;
  isBuiltIn: boolean;
  /** "idle" = available to the agent but not called in this run */
  state: "idle" | ToolRouteStatus;
  calls: number;
}

const BUILT_IN_KEY = "nexus_builtin";

/**
 * Chips for the Tools & Gateways panel: every connector the agent may call, plus any
 * connector seen in tool calls but not reported as available. Used connectors sort first.
 */
export function buildConnectorChips(
  available: AvailableConnector[] | undefined,
  routes: ToolRouteItem[] | undefined
): ConnectorChip[] {
  const chips = new Map<string, ConnectorChip>();
  for (const c of available || []) {
    chips.set(c.name, { key: c.key, name: c.name, isBuiltIn: c.key === BUILT_IN_KEY, state: "idle", calls: 0 });
  }

  const rank = { idle: 0, succeeded: 1, running: 2, failed: 3 } as const;
  for (const route of routes || []) {
    const status = toolRouteStatus(route);
    const chip = chips.get(route.connectorName) || {
      key: route.connectorKey || route.connectorName,
      name: route.connectorName,
      isBuiltIn: route.connectorKey === BUILT_IN_KEY,
      state: "idle" as const,
      calls: 0,
    };
    chips.set(route.connectorName, {
      ...chip,
      calls: chip.calls + 1,
      state: rank[status] > rank[chip.state] ? status : chip.state,
    });
  }

  return Array.from(chips.values()).sort((a, b) => {
    if ((a.calls > 0) !== (b.calls > 0)) return a.calls > 0 ? -1 : 1;
    if (a.isBuiltIn !== b.isBuiltIn) return a.isBuiltIn ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
}
