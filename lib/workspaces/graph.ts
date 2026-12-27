import type { Vec3 } from "@/lib/nexus/types";
import type { WorkspaceViewModel } from "./types";

/**
 * Deterministic 3D positions for workspaces around NEXUS Core [-1.15, 0.35, 0.4].
 * Personal workspace is fixed at [-5.0, 1.65, -2.8] (calm, distinct spatial zone).
 * Business workspaces are arranged at deterministic coordinates so reloading
 * or state updates maintain perfect spatial memory.
 */
const BUSINESS_ANCHORS: Vec3[] = [
  [4.25, 1.05, 0.15],
  [1.85, -3.35, -3.5],
  [3.25, 3.10, -2.4],
  [-2.20, -3.70, -1.9],
  [5.10, -1.30, 2.1],
  [-3.80, 2.90, 1.6],
  [4.60, 2.40, 1.8],
  [0.40, 4.10, -1.5],
  [-1.50, -4.20, 2.4],
  [3.90, -3.10, 1.2],
];

/**
 * Computes deterministic coordinates for any workspace index.
 */
export function getStableWorkspacePosition(
  type: "PERSONAL" | "BUSINESS",
  businessIndex: number
): Vec3 {
  if (type === "PERSONAL") {
    return [-5.0, 1.65, -2.8];
  }

  if (businessIndex < BUSINESS_ANCHORS.length) {
    return BUSINESS_ANCHORS[businessIndex];
  }

  // Fallback spiral for additional workspaces beyond predefined anchors
  const angle = (businessIndex * 137.5 * Math.PI) / 180;
  const radius = 4.2 + (businessIndex % 3) * 0.7;
  const y = ((businessIndex % 5) - 2) * 1.1;
  return [
    parseFloat((radius * Math.cos(angle)).toFixed(2)),
    parseFloat(y.toFixed(2)),
    parseFloat((radius * Math.sin(angle)).toFixed(2)),
  ];
}

export interface SpatialWorkspace {
  id: string;
  name: string;
  shortName: string;
  kind: "personal" | "business";
  type: "PERSONAL" | "BUSINESS";
  status: "ACTIVE" | "ARCHIVED" | "SUSPENDED";
  description: string;
  position: Vec3;
  role: string;
  region: string;
  currency: string;
  timezone: string;
  locale: string;
}

/**
 * Maps database workspace view models into spatial neural graph workspaces.
 * Excludes archived/suspended workspaces from active neural scene.
 */
export function mapWorkspacesToSpatial(
  workspaces: WorkspaceViewModel[]
): SpatialWorkspace[] {
  let businessCount = 0;

  return workspaces
    .filter(w => w.status === "ACTIVE")
    .map(w => {
      const isPersonal = w.type === "PERSONAL";
      const position = getStableWorkspacePosition(
        w.type,
        isPersonal ? 0 : businessCount++
      );

      return {
        id: w.id,
        name: w.name,
        shortName: w.name,
        kind: isPersonal ? "personal" : "business",
        type: w.type,
        status: w.status,
        description:
          w.description ||
          (isPersonal
            ? "Life, thoughtfully coordinated."
            : "Business operational workspace."),
        position,
        role: w.role,
        region: w.region,
        currency: w.currency,
        timezone: w.timezone,
        locale: w.locale,
      };
    });
}

/**
 * Deterministic 3D positions for deployed agents around NEXUS core in a workspace.
 */
export const AGENT_SPATIAL_ANCHORS: Record<string, Vec3> = {
  operations: [-4.35, 2.1, -0.55],
  sales: [2.65, 2.75, 0.65],
  executive_assistant: [-4.15, -1.75, 0.7],
  assistant: [-4.15, -1.75, 0.7],
  finance: [3.3, -0.65, 1.15],
  marketing: [0.3, -2.8, -0.8],
  personal_finance: [-4.2, 1.8, 0.4],
  "personal-finance": [-4.2, 1.8, 0.4],
  travel_planning: [3.05, 1.9, -0.6],
  travel: [3.05, 1.9, -0.6],
  daily_life: [1.0, -2.35, 0.9],
  "daily-life": [1.0, -2.35, 0.9],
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

