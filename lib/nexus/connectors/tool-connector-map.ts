import { connectorRegistry } from "./registry";

export interface ToolConnectorInfo {
  key: string;
  name: string;
  /** No-auth public connector or NEXUS built-in tools, rather than a workspace connection */
  isPublic: boolean;
}

export interface ConnectorToolSummary extends ToolConnectorInfo {
  toolCount: number;
}

export const BUILT_IN_TOOLS_CONNECTOR: ToolConnectorInfo = {
  key: "nexus_builtin",
  name: "NEXUS built-in tools",
  isPublic: true,
};

/** Model providers only accept [a-zA-Z0-9_-] in tool names, so `flights.search_prices` arrives as `flights_search_prices`. */
export function sanitizeToolName(toolKey: string): string {
  return toolKey.replace(/[^a-zA-Z0-9_-]/g, "_");
}

let toolToConnector: Map<string, ToolConnectorInfo> | null = null;

function getToolToConnector(): Map<string, ToolConnectorInfo> {
  if (toolToConnector) return toolToConnector;
  const map = new Map<string, ToolConnectorInfo>();
  for (const adapter of connectorRegistry.list()) {
    const info: ToolConnectorInfo = {
      key: adapter.key,
      name: adapter.name,
      isPublic: adapter.authType === "NO_AUTH",
    };
    for (const tool of adapter.listTools()) {
      if (!map.has(tool.key)) map.set(tool.key, info);
    }
  }
  toolToConnector = map;
  return map;
}

/**
 * Map a tool name as the model called it back to the registered key, using the
 * keys the run was allowed to call. Unknown names are returned unchanged.
 */
export function resolveToolKey(calledName: string, allowedToolKeys: string[]): string {
  if (allowedToolKeys.includes(calledName)) return calledName;
  return allowedToolKeys.find((k) => sanitizeToolName(k) === calledName) || calledName;
}

/** The connector that owns a tool, or the built-in group for registry-only tools (calculator, datetime, memory). */
export function connectorForTool(toolKey: string): ToolConnectorInfo {
  return getToolToConnector().get(toolKey) || BUILT_IN_TOOLS_CONNECTOR;
}

/** Group a run's callable tool keys by connector, connectors first and built-ins last. */
export function summarizeConnectorsForTools(toolKeys: string[]): ConnectorToolSummary[] {
  const byKey = new Map<string, ConnectorToolSummary>();
  for (const toolKey of new Set(toolKeys)) {
    const info = connectorForTool(toolKey);
    const existing = byKey.get(info.key);
    byKey.set(info.key, existing ? { ...existing, toolCount: existing.toolCount + 1 } : { ...info, toolCount: 1 });
  }
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.key === BUILT_IN_TOOLS_CONNECTOR.key) return 1;
    if (b.key === BUILT_IN_TOOLS_CONNECTOR.key) return -1;
    return a.name.localeCompare(b.name);
  });
}
