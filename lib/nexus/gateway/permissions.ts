import { GatewayIntegration } from "./types";

/**
 * Agent Permissions (RBAC + Capability-based authorization)
 * (Section 8 of Client Spec)
 *
 * Enforces that specialists only access authorized integrations and capabilities.
 * e.g. WSH Agent cannot access Company Payroll or Personal Gmail.
 * e.g. Travel Agent cannot access Company Finance.
 */

export interface AgentPermissionPolicy {
  allowedIntegrations: string[];   // Specific connector keys permitted
  restrictedIntegrations: string[];// Explicitly blocked connector keys
  conditionalPaymentApproval: boolean;
}

export const AGENT_PERMISSION_POLICIES: Record<string, AgentPermissionPolicy> = {
  // 1. Travel Agent
  travel_planning: {
    allowedIntegrations: [
      "transit_rail_maps",
      "public_weather",
      "public_fx",
      "public_browser",
      "google_calendar",
      "grab_ride",
    ],
    restrictedIntegrations: [
      "xero",
      "stripe",
      "autodesk",
      "procore",
      "sharepoint_project",
      "shopify",
    ],
    conditionalPaymentApproval: true, // Payment requires explicit approval
  },

  // 2. WSH Officer (Workplace Safety & Health)
  wsh_officer: {
    allowedIntegrations: [
      "autodesk",
      "sharepoint_project",
      "procore",
      "public_weather",
      "public_browser",
      "google_calendar",
      "slack",
      "microsoft_365",
    ],
    restrictedIntegrations: [
      "xero",
      "stripe",
      "grab_food",
      "shopify",
    ],
    conditionalPaymentApproval: false,
  },

  // 3. Finance Specialist
  finance: {
    allowedIntegrations: [
      "xero",
      "stripe",
      "public_fx",
      "google_drive",
      "google_gmail",
      "sharepoint_project",
    ],
    restrictedIntegrations: [
      "autodesk",
      "procore",
      "grab_ride",
      "grab_food",
    ],
    conditionalPaymentApproval: true,
  },

  // 4. Marketing Specialist
  marketing: {
    allowedIntegrations: [
      "public_browser",
      "google_drive",
      "google_calendar",
      "slack",
      "shopify",
      "mcp_server",
    ],
    restrictedIntegrations: [
      "xero",
      "stripe",
      "autodesk",
      "procore",
    ],
    conditionalPaymentApproval: false,
  },

  // 5. Operations Specialist
  operations: {
    allowedIntegrations: [
      "google_calendar",
      "google_gmail",
      "google_drive",
      "slack",
      "telegram",
      "twilio",
      "autodesk",
      "procore",
      "sharepoint_project",
      "custom_rest_api",
      "mcp_server",
      "public_browser",
    ],
    restrictedIntegrations: [
    ],
    conditionalPaymentApproval: true,
  },

  // 6. Personal Assistant
  personal_assistant: {
    allowedIntegrations: [
      "google_calendar",
      "google_gmail",
      "google_drive",
      "telegram",
      "grab_food",
      "grab_ride",
      "lifestyle_shopping",
      "public_weather",
      "public_fx",
      "public_browser",
    ],
    restrictedIntegrations: [
      "autodesk",
      "procore",
      "sharepoint_project",
      "xero",
    ],
    conditionalPaymentApproval: true,
  },
};

const AGENT_KEY_TO_POLICY: Record<string, string> = {
  travel_planning: "travel_planning",
  travel: "travel_planning",
  travel_specialist: "travel_planning",
  wsh_officer: "wsh_officer",
  wsh: "wsh_officer",
  safety: "wsh_officer",
  finance: "finance",
  finance_specialist: "finance",
  marketing: "marketing",
  marketing_specialist: "marketing",
  operations: "operations",
  operations_specialist: "operations",
  personal_assistant: "personal_assistant",
  executive_assistant: "personal_assistant",
};

export function checkAgentPermission(
  agentKey: string,
  connectorKey: string,
  action?: string
): { permitted: boolean; reason?: string } {
  // Exact key normalization and lookup (no fuzzy substring matching)
  const normKey = agentKey.toLowerCase().replace(/-/g, "_");
  const policyKey = AGENT_KEY_TO_POLICY[normKey] || (AGENT_PERMISSION_POLICIES[normKey] ? normKey : "operations");

  const policy = AGENT_PERMISSION_POLICIES[policyKey];
  if (!policy) {
    return { permitted: true };
  }

  // Check explicit blocklist
  if (policy.restrictedIntegrations.includes(connectorKey)) {
    return {
      permitted: false,
      reason: `Agent '${agentKey}' is restricted from accessing integration '${connectorKey}'.`,
    };
  }

  // Check allowed list
  if (
    !policy.allowedIntegrations.includes(connectorKey) &&
    !connectorKey.startsWith("public_")
  ) {
    return {
      permitted: false,
      reason: `Integration '${connectorKey}' is not in the permitted roster for agent '${agentKey}'.`,
    };
  }

  return { permitted: true };
}
