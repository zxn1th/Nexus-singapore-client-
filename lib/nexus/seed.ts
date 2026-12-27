import { productProfile } from "./product-profile";
import type { Agent, Approval, Connector, NeuralEdge, NeuralNode, Vec3, Workspace } from "./types";
import type { AgentDeploymentViewModel } from "@/lib/workspaces/agent-types";
export const profile = { name: "Owner", locale: "en-SG", timeZone: "Asia/Singapore", currency: "SGD", region: "Singapore" };
export const workspaces: Workspace[] = [
  { id: "personal", name: "Personal Workspace", shortName: "Personal", kind: "personal", description: "Life, thoughtfully coordinated.", position: [-5.0, 1.65, -2.8] },
  { id: "business", name: "NEXUS BUSINESS PTE. LTD.", shortName: "Nexus Business", kind: "business", description: "Your primary business workforce.", position: [4.25, 1.05, 0.15] },
  { id: "ventures", name: "Ventures", shortName: "Ventures", kind: "business", description: "A separate space for what comes next.", position: [1.85, -3.35, -3.5] },
];
export const agents: Agent[] = [
  { id: "operations", workspaceId: "business", name: "Operations", role: "Operational intelligence", capability: "Coordinate daily operations, surface exceptions, and prepare business summaries.", connectorIds: ["drive"], position: [-4.35, 2.1, -0.55], status: "active", activity: "Preparing the weekly operations brief" },
  { id: "sales", workspaceId: "business", name: "Sales", role: "Revenue relationships", capability: "Review your pipeline, prepare follow-ups, and keep lead context connected.", connectorIds: ["crm", "gmail-sales"], position: [2.65, 2.75, 0.65], status: "idle", activity: "Ready for your next instruction" },
  { id: "assistant", workspaceId: "business", name: "Executive Assistant", role: "Time & priorities", capability: "Coordinate authorised calendars, prepare meeting briefs, and resolve scheduling conflicts.", connectorIds: ["calendar"], position: [-4.15, -1.75, 0.7], status: "idle", activity: "Ready for your next instruction" },
  { id: "finance", workspaceId: "business", name: "Finance", role: "Financial clarity", capability: "Reconcile records, prepare payment proposals, and flag expenses for review.", connectorIds: ["xero"], position: [3.3, -0.65, 1.15], status: "waiting", activity: "A payment proposal needs your review" },
  { id: "marketing", workspaceId: "business", name: "Marketing", role: "Brand & growth", capability: "Prepare campaign plans, organise brand knowledge, and coordinate launches.", connectorIds: ["brand-files"], position: [0.3, -2.8, -0.8], status: "active", activity: "Preparing the Q4 campaign outline" },
  { id: "personal-finance", workspaceId: "personal", name: "Personal Finance", role: "Everyday financial clarity", capability: "Organise imported expenses and prepare a clear spending summary.", connectorIds: ["personal-files"], position: [-4.2, 1.8, 0.4], status: "idle", activity: "Ready to organise your expenses" },
  { id: "travel", workspaceId: "personal", name: "Travel Planning", role: "Considered journeys", capability: "Prepare itinerary drafts and organise travel documents. Bookings require a supported live service.", connectorIds: ["travel-files"], position: [3.05, 1.9, -0.6], status: "idle", activity: "Ready to plan your next journey" },
  { id: "daily-life", workspaceId: "personal", name: "Daily Life", role: "Life, in order", capability: "Prepare a weekly agenda from your personal calendar and keep everyday plans organised.", connectorIds: ["personal-calendar"], position: [1.0, -2.35, 0.9], status: "idle", activity: "Ready for your next instruction" },
];
export const connectors: Connector[] = [
  { id: "drive", workspaceId: "business", name: "Google Drive", shortName: "Drive", category: "Files", permission: "Read authorised operations files. No file deletion.", agentId: "operations", position: [-6.1, 3.0, -1.1], status: "idle", support: "Simulated" },
  { id: "crm", workspaceId: "business", name: "HubSpot CRM", shortName: "HubSpot", category: "CRM", permission: "Read assigned sample leads. Prepare updates for approval.", agentId: "sales", position: [5.25, 3.1, -0.2], status: "idle", support: "Simulated" },
  { id: "gmail-sales", workspaceId: "business", name: "Gmail", shortName: "Gmail", category: "Communication", permission: "Read authorised sales threads. Approval required before sending.", agentId: "sales", position: [5.2, 1.65, 0.4], status: "idle", support: "Simulated" },
  { id: "calendar", workspaceId: "business", name: "Google Calendar", shortName: "Calendar", category: "Calendar", permission: "Read business events. Calendar changes need your approval.", agentId: "assistant", position: [-6.1, -2.9, -0.5], status: "idle", support: "Simulated" },
  { id: "xero", workspaceId: "business", name: "Xero", shortName: "Xero", category: "Accounting", permission: "Read sample accounting records. Record prepared proposals after approval. No money movement.", agentId: "finance", position: [6.1, -1.45, 0.35], status: "idle", support: "Simulated" },
  { id: "brand-files", workspaceId: "business", name: "Brand Library", shortName: "Brand files", category: "Knowledge", permission: "Read sample brand guidelines and campaign documents.", agentId: "marketing", position: [1.8, -3.8, -1.3], status: "idle", support: "Import only" },
  { id: "personal-files", workspaceId: "personal", name: "Expense Files", shortName: "Expenses", category: "Files", permission: "Read imported personal expenses within this workspace only.", agentId: "personal-finance", position: [-6.0, 2.7, -0.6], status: "idle", support: "Import only" },
  { id: "travel-files", workspaceId: "personal", name: "Travel Documents", shortName: "Documents", category: "Travel", permission: "Read sample travel records. No live pricing or booking.", agentId: "travel", position: [5.2, 2.7, -1.3], status: "idle", support: "Import only" },
  { id: "personal-calendar", workspaceId: "personal", name: "Personal Calendar", shortName: "Calendar", category: "Calendar", permission: "Read sample personal events. Kept separate from business events.", agentId: "daily-life", position: [3.1, -3.4, 0.0], status: "idle", support: "Simulated" },
];
export const initialApproval: Approval = { id: "approval-finance", workspaceId: "business", agentId: "finance", connectorId: "xero", title: "Record a supplier payment proposal", amount: 2480, currency: "SGD", recipient: "Meridian Studio Pte. Ltd.", reason: "Financial records require owner approval. This proposal is ready for review; no funds will be transferred.", status: "pending", note: "October creative services · Invoice MS-1026" };
export const AGENT_SPATIAL_ANCHORS: Record<string, Vec3> = {
  operations: [-4.35, 2.1, -0.55],
  sales: [2.65, 2.75, 0.65],
  assistant: [-4.15, -1.75, 0.7],
  executive_assistant: [-4.15, -1.75, 0.7],
  finance: [3.3, -0.65, 1.15],
  marketing: [0.3, -2.8, -0.8],
  personal_finance: [-4.2, 1.8, 0.4],
  "personal-finance": [-4.2, 1.8, 0.4],
  travel_planning: [3.05, 1.9, -0.6],
  travel: [3.05, 1.9, -0.6],
  daily_life: [1.0, -2.35, 0.9],
  "daily-life": [1.0, -2.35, 0.9],
  general: [-3.8, 1.8, -0.6],
  social_media: [3.4, 2.2, 0.5],
  code: [-2.6, 3.2, 0.4],
  research: [2.8, -1.8, -0.8],
  browser: [3.6, 0.6, -1.2],
  data: [0.4, 3.6, -0.5],
  creative: [-4.2, -1.2, 0.8],
  communication: [-1.4, -3.4, 0.6],
  files: [1.6, -3.2, 0.9],
  automation: [-3.6, -2.6, -1.0],
};

export function getStableAgentPosition(agentKey: string, index: number = 0): Vec3 {
  if (AGENT_SPATIAL_ANCHORS[agentKey]) {
    return AGENT_SPATIAL_ANCHORS[agentKey];
  }
  const angle = (index * 60 * Math.PI) / 180;
  return [
    parseFloat((3.2 * Math.cos(angle)).toFixed(2)),
    parseFloat((2.0 * Math.sin(angle)).toFixed(2)),
    0.5,
  ];
}

/**
 * The circles around NEXUS on the home screen. Each one opens a page under /app/w/<workspace>/.
 * Plain names on purpose: most people using NEXUS are not into AI.
 */
export const CO_NEURAL_CORES: Array<{
  id: string;
  label: string;
  role: string;
  page: string;
  position: Vec3;
  color: string;
}> = [
  { id: "co-today", label: "Today", role: "Your morning summary", page: "today", position: [-5.8, 2.8, 0.4], color: "#00E5FF" },
  ...(productProfile() === "legacy" ? [
    { id: "co-invoices", label: "Invoices", role: "Bills & PayNow", page: "invoices", position: [5.6, 2.6, -0.4] as Vec3, color: "#69F0AE" },
    { id: "co-shopping", label: "Shopping list", role: "Things to buy", page: "shopping", position: [7.4, -0.7, 0.3] as Vec3, color: "#E040FB" },
  ] : [
    { id: "co-chat", label: "Chat", role: "Ask NEXUS anything", page: "chat", position: [5.6, 2.6, -0.4] as Vec3, color: "#69F0AE" },
    { id: "co-agents", label: "Agents", role: "Manage your AI workforce", page: "workforce", position: [7.4, -0.7, 0.3] as Vec3, color: "#E040FB" },
  ]),
  { id: "co-approvals", label: "Approvals", role: "Waiting for your OK", page: "approvals", position: [5.0, -3.9, 0.5], color: "#9585F0" },
  { id: "co-apps", label: "Connect apps", role: "Email, Telegram & more", page: "connections", position: [-5.0, -3.7, -0.5], color: "#FFB300" },
  { id: "co-files", label: "My files", role: "Ask about your documents", page: "second-brain", position: [-7.5, -0.5, 0.2], color: "#4FC3F7" },
];

/** Where a home-screen circle leads, or null for anything else. */
export function corePage(id: string): string | null {
  return CO_NEURAL_CORES.find((c) => c.id === id)?.page ?? null;
}

export function buildGraph(
  workspaceId: string | null,
  approval: Approval,
  activeEdges: string[],
  returning: boolean,
  disabledAgents: string[],
  customWorkspaces?: Array<{ id: string; shortName: string; position: Vec3; kind?: string; type?: string; role?: string; region?: string }>,
  customDeployments?: AgentDeploymentViewModel[]
): { nodes: NeuralNode[]; edges: NeuralEdge[] } {
  const nodes: NeuralNode[] = [{ id: "core", type: "nexus_core", workspaceId, label: "NEXUS", position: [-0.15, 0.15, 0.2], status: activeEdges.length ? "active" : "idle", priority: 10 }];
  const edges: NeuralEdge[] = [];
  const edge = (sourceId: string, targetId: string, type: NeuralEdge["type"], waiting = false) => {
    const id = `${sourceId}:${targetId}`;
    edges.push({ id, sourceId, targetId, type, direction: returning ? "return" : "forward", status: waiting ? "waiting" : activeEdges.includes(id) ? "active" : "idle", activityLevel: activeEdges.includes(id) ? 1 : 0.07, pulseSpeed: 0.34, priority: waiting ? 3 : 1 });
  };

  // The plain-English circles around NEXUS in the workspace view
  if (workspaceId) {
    CO_NEURAL_CORES.forEach((c) => {
      const isCoActive = activeEdges.length > 0;
      nodes.push({
        id: c.id,
        type: "co_core",
        workspaceId,
        label: c.label,
        position: c.position,
        status: isCoActive ? "active" : "idle",
        priority: 6,
        metadata: {
          role: c.role,
          color: c.color,
          page: c.page,
        },
      });
      edge("core", c.id, "agent_route");
    });
  }

  const list = customWorkspaces && customWorkspaces.length > 0 ? customWorkspaces : workspaces;
  if (!workspaceId) {
    list.forEach(w => {
      const role = "role" in w && w.role ? w.role : "OWNER";
      const type = "type" in w && w.type ? w.type : ("kind" in w && w.kind === "personal" ? "PERSONAL" : "BUSINESS");
      const region = "region" in w && w.region ? w.region : "SG";
      nodes.push({
        id: w.id,
        type: "workspace",
        workspaceId: w.id,
        label: w.shortName,
        position: w.position,
        status: w.id === "business" && approval.status === "pending" ? "waiting" : "idle",
        priority: 5,
        metadata: { role, type, region },
      });
      edge("core", w.id, "workspace");
    });
  } else if (customDeployments !== undefined) {
    // REAL DATABASE WORKFORCE RENDERING: Render ONLY active or selected specialist(s)
    // Idle state remains calm, spacious, and centered on NEXUS Core
    const activeKeys = new Set<string>();
    activeEdges.forEach(e => {
      if (e.startsWith("core:")) {
        activeKeys.add(e.replace("core:", "").toLowerCase());
      }
    });

    const activeDeployments = customDeployments.filter(d => {
      if (d.status === "RETIRED") return false;
      const key = d.agentKey.toLowerCase();
      const normKey = key.replace(/_/g, "-");
      const id = d.id.toLowerCase();
      return activeKeys.has(key) || activeKeys.has(normKey) || activeKeys.has(id);
    });

    activeDeployments.forEach((d, idx) => {
      const isPaused = d.status === "PAUSED";
      const normKey = d.agentKey.toLowerCase().replace(/_/g, "-");
      const position = AGENT_SPATIAL_ANCHORS[d.agentKey] ||
        AGENT_SPATIAL_ANCHORS[normKey] ||
        [2.8, idx === 0 ? 0.9 : idx % 2 === 1 ? 2.1 : -1.8, 0.4];

      nodes.push({
        id: d.id,
        type: "agent",
        workspaceId,
        label: d.displayName || d.name,
        position,
        status: "active",
        priority: 4,
        metadata: {
          agentKey: d.agentKey,
          status: d.status,
          category: d.category,
          role: d.role,
        },
      });
      edge("core", d.id, "agent_route", isPaused);
    });
  } else {
    // Legacy test runner compatibility
    agents.filter(a => a.workspaceId === workspaceId && !disabledAgents.includes(a.id)).forEach(a => {
      nodes.push({ id: a.id, type: "agent", workspaceId, label: a.name, position: a.position, status: activeEdges.includes(`core:${a.id}`) ? "active" : a.id === "finance" && approval.status === "pending" ? "waiting" : "idle", priority: 4 });
      edge("core", a.id, "agent_route");
      connectors.filter(c => c.agentId === a.id).forEach(c => { nodes.push({ id: c.id, type: "connector", workspaceId, label: c.shortName, position: c.position, status: activeEdges.includes(`${a.id}:${c.id}`) ? "active" : c.status, priority: 1 }); edge(a.id, c.id, "connector", a.id === "finance" && approval.status === "pending"); });
    });
    if (workspaceId === "business" && approval.status === "pending" && !disabledAgents.includes("finance")) nodes.push({ id: "approval-finance", type: "approval", workspaceId, label: "Review", position: [3.86, -1.62, 0.72], status: "waiting", priority: 3 });
  }
  return { nodes, edges };
}

