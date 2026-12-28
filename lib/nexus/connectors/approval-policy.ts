import type { ConnectorToolDefinition } from "./core/types";

/**
 * Which connector tool calls must wait for the user's explicit approval.
 * Enforced centrally in connectorService.executeTool so no adapter can skip it.
 */

const APPROVAL_ACTION_CLASSES = new Set(["SEND_EXTERNAL", "DELETE_EXTERNAL", "FINANCIAL_WRITE", "ACCOUNT_ADMIN"]);
const APPROVAL_RISK_LEVELS = new Set(["HIGH", "CRITICAL"]);

/** Prefix of keys only NEXUS itself may set on tool input (e.g. __nexus_approved). */
const INTERNAL_KEY_PREFIX = "__nexus";

/** Removes NEXUS-internal keys so a model can never pass __nexus_approved (or similar) itself. */
export function stripInternalKeys(input: Record<string, unknown> | undefined | null): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input || {})) {
    if (!key.startsWith(INTERNAL_KEY_PREFIX)) clean[key] = value;
  }
  return clean;
}

export function toolRequiresApproval(tool: ConnectorToolDefinition | undefined, input: Record<string, unknown>): boolean {
  if (!tool) return true; // unknown tools fail closed
  if (APPROVAL_ACTION_CLASSES.has(tool.actionClass)) return true;
  if (APPROVAL_RISK_LEVELS.has(tool.riskLevel)) return true;
  try {
    return Boolean(tool.approvalWhen?.(input));
  } catch {
    return true;
  }
}

const LOW_RISK = "LOW";

/**
 * Tools an agent deployment may only use when the workspace granted it the connection
 * (an AgentConnectorPermission row): everything that needs approval, plus external writes
 * of MEDIUM risk and up (drafts, notes, pages, uploads).
 */
export function toolNeedsAgentGrant(tool: ConnectorToolDefinition | undefined, input: Record<string, unknown>): boolean {
  if (toolRequiresApproval(tool, input)) return true;
  return tool!.actionClass === "WRITE_EXTERNAL" && tool!.riskLevel !== LOW_RISK;
}
