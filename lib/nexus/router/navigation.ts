import { RoutingPlan } from "./schemas";
import { getUserWorkspaces } from "@/lib/workspaces/workspace.service";
import { answerHowTo } from "../help/how-to";

/**
 * Deterministic Navigation & Platform Intent Evaluator (Sections 79-82)
 * Recognizes common workspace switching, platform navigation, and owner summary requests
 * without requiring expensive LLM router calls.
 */
export async function tryResolveNavigationIntent(
  userId: string,
  command: string,
  currentWorkspaceId?: string
): Promise<RoutingPlan | null> {
  const normalized = command.trim().toLowerCase();

  // 0. "How do I ..." questions about using NEXUS: answered from NEXUS's own guides, no AI call.
  if (currentWorkspaceId) {
    const howTo = answerHowTo(command, currentWorkspaceId);
    if (howTo) {
      return {
        intent: `how_to_${howTo.topic}`,
        mode: "DIRECT_REPLY",
        actionClass: "KNOWLEDGE_REASONING",
        selectedAgentDeploymentIds: [],
        requiredCapabilities: [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: "Answered from the NEXUS guides.",
        directResponse: howTo.text,
      };
    }
  }

  // 1. Personal Workspace Navigation
  if (
    normalized === "open my personal workspace" ||
    normalized === "switch to personal" ||
    normalized === "go to personal" ||
    normalized === "open personal"
  ) {
    try {
      const workspaces = await getUserWorkspaces(userId);
      const personal = workspaces.find((w) => w.type === "PERSONAL" && w.status === "ACTIVE");
      if (personal) {
        return {
          intent: "navigation_personal_workspace",
          mode: "NAVIGATION",
          actionClass: "NAVIGATION",
          selectedAgentDeploymentIds: [],
          requiredCapabilities: [],
          requiresExternalData: false,
          requiredConnectors: [],
          canExecuteNow: true,
          approvalLikelyRequired: false,
          reason: "Direct deterministic navigation to personal workspace.",
          navigationRoute: `/app/w/${personal.id}`,
          directResponse: `Opening your personal workspace (${personal.name}).`
        };
      }
    } catch {
      // Fall through to semantic router if DB lookup fails
    }
  }

  // 2. Owner-level workspace inventory: "Which businesses do I own?"
  if (
    normalized === "which businesses do i own?" ||
    normalized === "which businesses do i own" ||
    normalized === "list my businesses" ||
    normalized === "show my businesses"
  ) {
    try {
      const workspaces = await getUserWorkspaces(userId);
      const ownedBusinesses = workspaces.filter(
        (w) => w.type === "BUSINESS" && w.role === "OWNER" && w.status === "ACTIVE"
      );

      if (ownedBusinesses.length === 0) {
        return {
          intent: "list_owned_businesses",
          mode: "DIRECT_REPLY",
          actionClass: "NAVIGATION",
          selectedAgentDeploymentIds: [],
          requiredCapabilities: [],
          requiresExternalData: false,
          requiredConnectors: [],
          canExecuteNow: true,
          approvalLikelyRequired: false,
          reason: "Deterministic owner workspace listing.",
          directResponse: "You currently do not own any active business workspaces in NEXUS."
        };
      }

      const listStr = ownedBusinesses.map((b) => `• **${b.name}** (${b.region})`).join("\n");
      return {
        intent: "list_owned_businesses",
        mode: "DIRECT_REPLY",
        actionClass: "NAVIGATION",
        selectedAgentDeploymentIds: [],
        requiredCapabilities: [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: "Deterministic owner workspace listing.",
        directResponse: `You own the following active business workspace(s):\n\n${listStr}`
      };
    } catch {
      // Fall through
    }
  }

  // 3. Switch to specific workspace by name: "Switch to Atlas" / "Open Atlas"
  const switchMatch = normalized.match(/^(?:switch to|open|go to)\s+([a-z0-9\s\-]+)$/i);
  if (switchMatch && switchMatch[1]) {
    const targetName = switchMatch[1].trim().toLowerCase();
    // Exclude general phrases like "workforce", "catalogue", "settings", "finance"
    const reservedPhrases = ["workforce", "catalogue", "settings", "members", "connectors", "finance", "sales", "marketing", "operations"];
    if (!reservedPhrases.includes(targetName)) {
      try {
        const workspaces = await getUserWorkspaces(userId);
        const match = workspaces.find(
          (w) => w.status === "ACTIVE" && (w.name.toLowerCase() === targetName || w.slug.toLowerCase() === targetName)
        );
        if (match) {
          return {
            intent: `navigation_workspace_${match.slug}`,
            mode: "NAVIGATION",
            actionClass: "NAVIGATION",
            selectedAgentDeploymentIds: [],
            requiredCapabilities: [],
            requiresExternalData: false,
            requiredConnectors: [],
            canExecuteNow: true,
            approvalLikelyRequired: false,
            reason: `Direct deterministic switch to workspace "${match.name}".`,
            navigationRoute: `/app/w/${match.id}`,
            directResponse: `Switching to workspace: ${match.name}.`
          };
        }
      } catch {
        // Fall through
      }
    }
  }

  // 4. Platform UI links in current workspace context
  if (currentWorkspaceId) {
    if (normalized === "show workforce" || normalized === "open workforce" || normalized === "workforce") {
      return {
        intent: "navigation_workforce",
        mode: "NAVIGATION",
        actionClass: "NAVIGATION",
        selectedAgentDeploymentIds: [],
        requiredCapabilities: [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: "Direct deterministic navigation to workspace workforce.",
        navigationRoute: `/app/w/${currentWorkspaceId}/workforce`,
        directResponse: "Opening workforce dashboard."
      };
    }

    if (normalized === "browse workforce" || normalized === "open catalogue" || normalized === "view catalogue") {
      return {
        intent: "navigation_catalogue",
        mode: "NAVIGATION",
        actionClass: "NAVIGATION",
        selectedAgentDeploymentIds: [],
        requiredCapabilities: [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: "Direct deterministic navigation to agent catalogue.",
        navigationRoute: `/app/w/${currentWorkspaceId}/workforce/catalogue`,
        directResponse: "Opening AI agent catalogue."
      };
    }

    if (normalized === "open settings" || normalized === "workspace settings") {
      return {
        intent: "navigation_settings",
        mode: "NAVIGATION",
        actionClass: "NAVIGATION",
        selectedAgentDeploymentIds: [],
        requiredCapabilities: [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: "Direct deterministic navigation to workspace settings.",
        navigationRoute: `/app/w/${currentWorkspaceId}/settings`,
        directResponse: "Opening workspace settings."
      };
    }
  }

  return null;
}
