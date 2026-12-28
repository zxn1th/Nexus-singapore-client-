import { connectorService } from "./service";
import { errorMessage } from "@/lib/error-message";

/**
 * Helpers with one narrow job get a fixed, short list of connector tools and nothing else.
 * Customer Reply Helper may read mail and save a draft; it is never handed a tool that sends,
 * deletes or posts, so every reply is sent by the owner.
 */
const NARROW_ROLE_CONNECTOR_TOOLS: Record<string, (toolKey: string) => boolean> = {
  customer_reply_helper: (k) =>
    ["gmail.search_messages", "gmail.get_message", "gmail.list_threads", "gmail.create_draft", "microsoft.list_messages"].includes(k),
  get_found_online: (k) => k === "browser.fetch_page" || k === "browser.search",
  quote_proposal_writer: (k) => k === "invoice.create",
  // Customer-facing helpers added in 0.1.31. NEXUS Help and Social Post Writer get no connector
  // tools at all; Email Writer may read mail and save a draft; Website and SEO Helper only reads pages.
  nexus_help: () => false,
  post_writer: () => false,
  email_writer: (k) => ["gmail.search_messages", "gmail.get_message", "gmail.list_threads", "gmail.create_draft"].includes(k),
  website_helper: (k) => k === "browser.fetch_page",
  // Business Systems helpers: no connector tools at all. They draft in the chat; the owner copies.
  hr_helper: () => false,
  legal_helper: () => false,
  // Property Agent Pack: only the Real Estate Automator tools. No Gmail, no send, no delete.
  property_agent_assistant: (k) => k.startsWith("realestate."),
};

/**
 * Role-filter connector tool keys so each agent only receives the connector
 * tools that fit its job. Keeps tool lists small for weaker models and stops
 * e.g. a finance agent from receiving GitHub tools.
 */
export function filterConnectorToolKeysForRole(
  agentKey: string,
  toolKeys: string[],
  grantedToolKeys?: ReadonlySet<string>
): string[] {
  const key = (agentKey || "").toLowerCase();
  // Own keys only: an agent key such as "constructor" must not pick up a built-in object member.
  if (Object.hasOwn(NARROW_ROLE_CONNECTOR_TOOLS, key)) return toolKeys.filter(NARROW_ROLE_CONNECTOR_TOOLS[key]);
  const has = (...needles: string[]) => needles.some((n) => key.includes(n));

  return toolKeys.filter((k) => {
    // No role implicitly grants access to an arbitrary remote MCP server.
    // Narrow helpers above must still obey their fixed lists even after a grant.
    if (k.startsWith("mcp.")) return grantedToolKeys?.has(k) === true;
    // Real Estate Automator tools go to the Property Agent Assistant only (its own entry above).
    if (k.startsWith("realestate.")) return false;
    if (k.startsWith("github.")) {
      if (key === "nb-commit-archaeologist") {
        return ["github.list_repositories", "github.list_commits", "github.list_pull_requests", "github.get_file"].includes(k);
      }
      if (key === "nb-dependency-doctor") {
        return ["github.list_repositories", "github.get_file"].includes(k);
      }
      if (!has("code", "automation", "general")) return false;
    }
    if (k.startsWith("telegram.") && !has("communication", "social", "general")) return false;
    if (k.startsWith("instagram.") && !has("instagram", "social", "marketing", "creative", "general")) return false;
    // TikTok: Shiok Gadgets SG product videos only (the brand rule is checked inside the tools).
    if (k.startsWith("tiktok.") && !has("tiktok", "social", "marketing", "creative", "general")) return false;
    if (k.startsWith("gmail.") && !has("communication", "operations", "general", "executive_assistant")) return false;
    if (k.startsWith("calendar.") && !has("communication", "operations", "general", "executive_assistant", "daily_life")) return false;
    if (k.startsWith("drive.") && !has("files", "research", "operations", "general", "creative")) return false;
    if (k.startsWith("duffel.") && !has("travel", "general", "executive_assistant", "daily_life", "operations")) return false;
    if ((k.startsWith("flights.") || k.startsWith("travel.") || k.startsWith("hotels.") || k.startsWith("transport.") || k.startsWith("activities.") || k.startsWith("transit.")) && !has("travel", "general", "executive_assistant", "daily_life", "operations")) return false;
    if ((k.startsWith("food.") || k.startsWith("groceries.")) && !has("daily_life", "general", "executive_assistant", "meal")) return false;
    if (k.startsWith("flat.") && !has("daily_life", "general", "executive_assistant", "finance", "research", "property", "real_estate")) return false;
    if (k.startsWith("invoice.") && !has("finance", "sales", "operations", "general", "executive_assistant")) return false;
    if (k.startsWith("safety.") && !has("wsh", "safety", "operations", "general", "executive_assistant")) return false;
    if (k.startsWith("shop.") && !has("daily_life", "general", "executive_assistant", "shopping", "operations", "sales")) return false;
    if (k.startsWith("rides.") && !has("daily_life", "general", "executive_assistant", "travel")) return false;
    if (k.startsWith("microsoft.") && !has("communication", "operations", "general", "executive_assistant", "files", "research")) return false;
    if (k.startsWith("slack.") && !has("communication", "social", "support", "operations", "general", "executive_assistant")) return false;
    if ((k.startsWith("twilio.") || k.startsWith("whatsapp.")) && !has("communication", "social", "support", "operations", "general", "executive_assistant")) return false;
    if (k.startsWith("notion.") && !has("files", "research", "meeting", "creative", "operations", "general", "executive_assistant")) return false;
    if ((k.startsWith("xero.") || k === "record_supplier_payment") && !has("finance", "data", "operations", "general", "executive_assistant")) return false;
    if (k.startsWith("stripe.") && !has("finance", "data", "sales", "fraud", "operations", "general")) return false;
    if (k.startsWith("hubspot.") && !has("sales", "marketing", "gtm", "support", "data", "operations", "general")) return false;
    if (k.startsWith("shopify.") && !has("sales", "marketing", "data", "operations", "general")) return false;
    return true;
  });
}

export interface AgentConnectionToolAccess {
  connectionId: string;
  connectorKey: string;
  displayName: string;
  toolKeys: string[];
}

export interface ResolvedConnectorToolAccess {
  toolKeys: string[];
  connectorNames: string[];
  /** Workspace connections (public no-auth connectors excluded) with at least one callable tool. */
  connections: AgentConnectionToolAccess[];
}

/**
 * Resolve the connector tools a deployed agent may call in this workspace:
 * explicit AgentConnectorPermission rows first, otherwise every CONNECTED
 * workspace connection, plus the public no-auth connectors. Failures are
 * logged and degrade to "no connector tools" rather than failing the run.
 */
export async function resolveConnectorToolAccess(params: {
  workspaceId: string;
  agentDeploymentId?: string;
  agentKey: string;
}): Promise<ResolvedConnectorToolAccess> {
  if (!params.workspaceId || !params.agentDeploymentId) {
    return { toolKeys: [], connectorNames: [], connections: [] };
  }

  try {
    const permitted = await connectorService.getPermittedToolsForAgent({
      workspaceId: params.workspaceId,
      agentDeploymentId: params.agentDeploymentId,
    });

    const toolKeys = filterConnectorToolKeysForRole(
      params.agentKey,
      permitted.map((p) => p.toolKey),
      // getPermittedToolsForAgent only returns grant-required tools for active,
      // explicit permissions on this deployment and connection.
      new Set(permitted.filter((p) => p.tool.requiresAgentGrant && p.connectionId !== "public_virtual").map((p) => p.toolKey))
    );
    const allowed = new Set(toolKeys);
    const connectorNames = Array.from(
      new Set(
        permitted
          .filter((p) => allowed.has(p.toolKey) && p.connectionId !== "public_virtual")
          .map((p) => p.displayName)
      )
    );

    const byConnection = new Map<string, AgentConnectionToolAccess>();
    for (const p of permitted) {
      if (!allowed.has(p.toolKey) || p.connectionId === "public_virtual") continue;
      const entry = byConnection.get(p.connectionId) ?? {
        connectionId: p.connectionId,
        connectorKey: p.connectorKey,
        displayName: p.displayName,
        toolKeys: [],
      };
      byConnection.set(p.connectionId, {
        ...entry,
        toolKeys: entry.toolKeys.includes(p.toolKey) ? entry.toolKeys : [...entry.toolKeys, p.toolKey],
      });
    }

    return { toolKeys: Array.from(allowed), connectorNames, connections: Array.from(byConnection.values()) };
  } catch (err) {
    console.warn(
      `[NEXUS ConnectorAccess] Could not resolve connector tools for agent ${params.agentKey}: ${errorMessage(err, "") || err}`
    );
    return { toolKeys: [], connectorNames: [], connections: [] };
  }
}
