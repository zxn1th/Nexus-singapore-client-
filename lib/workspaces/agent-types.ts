export interface AgentCatalogueItemViewModel {
  id: string;
  key: string;
  name: string;
  shortDescription: string;
  longDescription: string;
  category: "BUSINESS" | "PERSONAL";
  workspaceType: "BUSINESS" | "PERSONAL" | "BOTH";
  catalogueStatus: "ACTIVE" | "COMING_SOON" | "DISABLED" | "RETIRED";
  version: string;
  iconKey: string | null;
  visualSignature: string | null;
  capabilities: string[];
  isCompatible: boolean;
  access: {
    requestStatus: "REQUESTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "CANCELLED" | null;
    requestId: string | null;
    entitlementStatus: "PENDING" | "ACTIVE" | "SUSPENDED" | "EXPIRED" | "REVOKED" | null;
    entitlementId: string | null;
    deploymentStatus: "DEPLOYED" | "PAUSED" | "RETIRED" | null;
    deploymentId: string | null;
    displayName: string | null;
  };
}

export interface AgentDeploymentViewModel {
  id: string;
  workspaceId: string;
  agentDefinitionId: string;
  agentKey: string;
  name: string;
  displayName: string | null;
  role: string;
  status: "DEPLOYED" | "PAUSED" | "RETIRED";
  category: "BUSINESS" | "PERSONAL";
  capabilities: string[];
  visualSignature: string | null;
  deployedAt: string;
  pausedAt: string | null;
  configuration: Record<string, unknown> | null;
}

export interface AgentAccessRequestViewModel {
  id: string;
  workspaceId: string;
  agentDefinitionId: string;
  agentKey: string;
  agentName: string;
  status: "REQUESTED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "CANCELLED";
  message: string | null;
  createdAt: string;
}
