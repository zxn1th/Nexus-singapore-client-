import { initializationTimeouts, retryInitialization } from "./initialization";
import type { AgentEntitlement, Prisma } from "@prisma/client";
import { agentCapabilities, publicAgentSettings, storedAgentSettings } from "./agent-settings";
import { agentAvailable } from "../nexus/product-profile";
import { nexusDb } from "@/lib/auth/db";
import { requireWorkspaceAccess, requireWorkspaceRole } from "./authorization";
import { OFFICIAL_AGENT_CATALOGUE, MODERN_AGENT_CATALOGUE, NEXUSBOT_AGENT_CATALOGUE } from "./agent-catalog.data";
import type {
  AgentCatalogueItemViewModel,
  AgentDeploymentViewModel,
  AgentAccessRequestViewModel,
} from "./agent-types";

export class AgentServiceError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400
  ) {
    super(message);
    this.name = "AgentServiceError";
  }
}

function currentEntitlement(entitlement: AgentEntitlement, now = new Date()) {
  if (entitlement.status !== "ACTIVE") return entitlement.status;
  if (entitlement.expiresAt && entitlement.expiresAt <= now) return "EXPIRED";
  if (entitlement.startsAt && entitlement.startsAt > now) return "PENDING";
  return "ACTIVE";
}

/** A deployment and its grant must refer to the same workspace and definition. */
export function hasActiveAgentAccess(deployment: {
  workspaceId: string;
  agentDefinitionId: string;
  entitlement: AgentEntitlement;
  agentDefinition: { key: string; status: string };
}) {
  const { entitlement, agentDefinition } = deployment;
  return agentAvailable(agentDefinition.key) && agentDefinition.status === "ACTIVE"
    && entitlement.workspaceId === deployment.workspaceId
    && entitlement.agentDefinitionId === deployment.agentDefinitionId
    && currentEntitlement(entitlement) === "ACTIVE";
}

/**
 * Idempotently seeds the official NEXUS agent catalogue definitions into the database.
 */
export async function seedAgentDefinitions(db = nexusDb): Promise<void> {
  return retryInitialization(() => syncCatalogue(db));
}

async function syncCatalogue(db: typeof nexusDb) {
  const combinedCatalogue = [
    ...OFFICIAL_AGENT_CATALOGUE,
    ...MODERN_AGENT_CATALOGUE,
    ...(NEXUSBOT_AGENT_CATALOGUE || []),
  ];
  // Browsing Workforce should be read-only after the first load of a release.
  const definitions = await db.agentDefinition.findMany();
  const existing = new Map(definitions.map(def => [def.key, def]));
  const officialKeys = new Set(combinedCatalogue.map(def => def.key));
  const obsolete = definitions.filter(d => !officialKeys.has(d.key) && ["ACTIVE", "COMING_SOON"].includes(d.status));
  if (obsolete.length) {
    await db.agentDefinition.updateMany({
      where: { id: { in: obsolete.map(d => d.id) }, status: { in: ["ACTIVE", "COMING_SOON"] } },
      data: { status: "RETIRED" },
    });
  }

  const additions: Prisma.AgentDefinitionCreateManyInput[] = [];
  for (const def of combinedCatalogue) {
    const current = existing.get(def.key);
    if (current?.status === "DISABLED" || current?.status === "RETIRED") continue;
    const values = { ...def, capabilities: JSON.stringify(def.capabilities) };
    if (!current) {
      additions.push(values);
      continue;
    }
    if (Object.entries(values).every(([key, value]) => current[key as keyof typeof values] === value)) continue;
    await db.agentDefinition.updateMany({
      where: { key: def.key, status: { notIn: ["DISABLED", "RETIRED"] } },
      data: values,
    });
  }
  if (additions.length) await db.agentDefinition.createMany({ data: additions });
}

/**
 * Fetches the agent catalogue for a specific workspace with full entitlement and deployment status.
 */
export async function getAgentCatalogueForWorkspace(
  workspaceId: string,
  userId: string,
  db = nexusDb
): Promise<AgentCatalogueItemViewModel[]> {
  await requireWorkspaceAccess(userId, workspaceId);

  // Ensure catalogue exists
  await seedAgentDefinitions(db);

  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, type: true, status: true },
  });

  if (!workspace) {
    throw new AgentServiceError("Workspace not found", 404);
  }

  const [definitions, entitlements, deployments, requests] = await Promise.all([
    db.agentDefinition.findMany({
      where: { status: { in: ["ACTIVE", "COMING_SOON"] } },
      orderBy: [{ category: "asc" }, { name: "asc" }],
    }),
    db.agentEntitlement.findMany({
      where: { workspaceId },
    }),
    db.agentDeployment.findMany({
      where: { workspaceId },
    }),
    db.agentAccessRequest.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const isPersonal = workspace.type === "PERSONAL";

  return definitions.filter(def => agentAvailable(def.key)).map(def => {
    const isCompatible = isPersonal
      ? def.workspaceType === "PERSONAL" || def.workspaceType === "BOTH"
      : def.workspaceType === "BUSINESS" || def.workspaceType === "BOTH";

    const entitlement = entitlements.find(e => e.agentDefinitionId === def.id);
    const deployment = deployments.find(d => d.agentDefinitionId === def.id && d.status !== "RETIRED");
    const activeOrRecentRequest = requests.find(r => r.agentDefinitionId === def.id);

    let capabilities: string[] = [];
    if (def.capabilities) {
      try {
        capabilities = JSON.parse(def.capabilities);
      } catch {
        capabilities = [];
      }
    }

    return {
      id: def.id,
      key: def.key,
      name: def.name,
      shortDescription: def.shortDescription,
      longDescription: def.longDescription,
      category: def.category as "BUSINESS" | "PERSONAL",
      workspaceType: def.workspaceType as "BUSINESS" | "PERSONAL" | "BOTH",
      catalogueStatus: def.status as "ACTIVE" | "COMING_SOON" | "DISABLED" | "RETIRED",
      version: def.version,
      iconKey: def.iconKey,
      visualSignature: def.visualSignature,
      capabilities,
      isCompatible,
      access: {
        requestStatus: activeOrRecentRequest?.status ?? null,
        requestId: activeOrRecentRequest?.id ?? null,
        entitlementStatus: entitlement ? currentEntitlement(entitlement) : null,
        entitlementId: entitlement?.id ?? null,
        deploymentStatus: deployment?.status ?? null,
        deploymentId: deployment?.id ?? null,
        displayName: deployment?.displayName ?? null,
      },
    };
  });
}

/**
 * Submits an access/quote request for an agent definition in a workspace.
 */
export async function requestAgentAccess(
  workspaceId: string,
  agentDefinitionIdOrKey: string,
  userId: string,
  message?: string,
  db = nexusDb
): Promise<AgentAccessRequestViewModel> {
  await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);

  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
  });

  if (!workspace) {
    throw new AgentServiceError("Workspace not found", 404);
  }

  if (workspace.status === "ARCHIVED") {
    throw new AgentServiceError("Cannot request agent access for an archived workspace", 400);
  }

  const definition = await db.agentDefinition.findFirst({
    where: {
      OR: [{ id: agentDefinitionIdOrKey }, { key: agentDefinitionIdOrKey }],
    },
  });

  if (!definition || !agentAvailable(definition.key)) {
    throw new AgentServiceError("Agent definition not found", 404);
  }

  if (definition.status !== "ACTIVE") {
    throw new AgentServiceError("This agent is not currently available for request", 400);
  }

  // Compatibility validation
  if (workspace.type === "PERSONAL" && definition.workspaceType === "BUSINESS") {
    throw new AgentServiceError("Business agents cannot be requested in personal workspaces", 400);
  }
  if (workspace.type === "BUSINESS" && definition.workspaceType === "PERSONAL") {
    throw new AgentServiceError("Personal agents cannot be requested in business workspaces", 400);
  }

  // Check if active entitlement already exists
  const existingEntitlement = await db.agentEntitlement.findUnique({
    where: {
      workspaceId_agentDefinitionId: {
        workspaceId,
        agentDefinitionId: definition.id,
      },
    },
  });

  if (existingEntitlement && currentEntitlement(existingEntitlement) === "ACTIVE") {
    throw new AgentServiceError("Access for this agent has already been granted to this workspace", 400);
  }

  // Check for duplicate pending requests
  const existingPendingRequest = await db.agentAccessRequest.findFirst({
    where: {
      workspaceId,
      agentDefinitionId: definition.id,
      status: { in: ["REQUESTED", "UNDER_REVIEW"] },
    },
  });

  if (existingPendingRequest) {
    return {
      id: existingPendingRequest.id,
      workspaceId: existingPendingRequest.workspaceId,
      agentDefinitionId: existingPendingRequest.agentDefinitionId,
      agentKey: definition.key,
      agentName: definition.name,
      status: existingPendingRequest.status,
      message: existingPendingRequest.message,
      createdAt: existingPendingRequest.createdAt.toISOString(),
    };
  }

  const newRequest = await db.agentAccessRequest.create({
    data: {
      workspaceId,
      agentDefinitionId: definition.id,
      requestedById: userId,
      status: "REQUESTED",
      message: message?.trim() || null,
    },
  });

  return {
    id: newRequest.id,
    workspaceId: newRequest.workspaceId,
    agentDefinitionId: newRequest.agentDefinitionId,
    agentKey: definition.key,
    agentName: definition.name,
    status: newRequest.status,
    message: newRequest.message,
    createdAt: newRequest.createdAt.toISOString(),
  };
}

/**
 * Grants an active entitlement to a workspace (Internal/dev script/test helper).
 * Never callable by normal users directly through an unauthenticated endpoint.
 */
export async function grantAgentEntitlement(
  workspaceId: string,
  agentDefinitionIdOrKey: string,
  grantedBy: string = "system",
  notes?: string,
  db = nexusDb
) {
  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
  });

  if (!workspace) {
    throw new AgentServiceError("Workspace not found", 404);
  }

  if (workspace.status === "ARCHIVED") {
    throw new AgentServiceError("Cannot grant entitlement to an archived workspace", 400);
  }

  const definition = await db.agentDefinition.findFirst({
    where: {
      OR: [{ id: agentDefinitionIdOrKey }, { key: agentDefinitionIdOrKey }],
    },
  });

  if (!definition || !agentAvailable(definition.key)) {
    throw new AgentServiceError("Agent definition not found", 404);
  }

  // Compatibility validation
  if (workspace.type === "PERSONAL" && definition.workspaceType === "BUSINESS") {
    throw new AgentServiceError("Business agents cannot be granted to personal workspaces", 400);
  }
  if (workspace.type === "BUSINESS" && definition.workspaceType === "PERSONAL") {
    throw new AgentServiceError("Personal agents cannot be granted to business workspaces", 400);
  }

  return await db.$transaction(async tx => {
    const entitlement = await tx.agentEntitlement.upsert({
      where: {
        workspaceId_agentDefinitionId: {
          workspaceId,
          agentDefinitionId: definition.id,
        },
      },
      create: {
        workspaceId,
        agentDefinitionId: definition.id,
        status: "ACTIVE",
        source: "CUSTOM_QUOTE",
        grantedBy,
        grantedAt: new Date(),
        startsAt: new Date(),
        notes: notes || "Granted via entitlement service",
      },
      update: {
        status: "ACTIVE",
        grantedBy,
        grantedAt: new Date(),
        startsAt: new Date(),
        expiresAt: null,
        notes: notes || "Granted via entitlement service",
      },
    });

    // Mark pending request as APPROVED if exists
    await tx.agentAccessRequest.updateMany({
      where: {
        workspaceId,
        agentDefinitionId: definition.id,
        status: { in: ["REQUESTED", "UNDER_REVIEW"] },
      },
      data: {
        status: "APPROVED",
        reviewedAt: new Date(),
        reviewedBy: grantedBy,
      },
    });

    return entitlement;
  });
}

/**
 * Deploys an agent into an authorized workspace.
 * Requires workspace membership, OWNER/ADMIN role, active workspace, active definition,
 * workspace type compatibility, and ACTIVE entitlement for this exact workspace.
 */
export async function deployAgent(
  workspaceId: string,
  agentDefinitionIdOrKey: string,
  userId: string,
  configuration?: Record<string, unknown>,
  displayName?: string,
  db = nexusDb
): Promise<AgentDeploymentViewModel> {
  await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);

  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
  });

  if (!workspace) {
    throw new AgentServiceError("Workspace not found", 404);
  }

  if (workspace.status === "ARCHIVED") {
    throw new AgentServiceError("Cannot deploy agents into an archived workspace", 400);
  }

  const definition = await db.agentDefinition.findFirst({
    where: {
      OR: [{ id: agentDefinitionIdOrKey }, { key: agentDefinitionIdOrKey }],
    },
  });

  if (!definition || !agentAvailable(definition.key)) {
    throw new AgentServiceError("Agent definition not found", 404);
  }

  if (definition.status !== "ACTIVE") {
    throw new AgentServiceError("This agent definition is not active", 400);
  }

  // Strict compatibility check
  if (workspace.type === "PERSONAL" && definition.workspaceType === "BUSINESS") {
    throw new AgentServiceError("Business agents cannot be deployed to personal workspaces", 400);
  }
  if (workspace.type === "BUSINESS" && definition.workspaceType === "PERSONAL") {
    throw new AgentServiceError("Personal agents cannot be deployed to business workspaces", 400);
  }

  // Strict entitlement check: must exist, must be ACTIVE, must belong to THIS workspace
  const entitlement = await db.agentEntitlement.findUnique({
    where: {
      workspaceId_agentDefinitionId: {
        workspaceId,
        agentDefinitionId: definition.id,
      },
    },
  });

  if (!entitlement || currentEntitlement(entitlement) !== "ACTIVE") {
    throw new AgentServiceError(
      "Access has not been purchased. An active entitlement is required to deploy this agent.",
      403
    );
  }

  const deployment = await db.$transaction(async tx => {
    const existing = await tx.agentDeployment.findUnique({
      where: {
        workspaceId_agentDefinitionId: {
          workspaceId,
          agentDefinitionId: definition.id,
        },
      },
    });

    if (existing) {
      if (existing.status === "DEPLOYED" && !configuration && (!displayName || existing.displayName === displayName.trim())) {
        return existing;
      }
      return await tx.agentDeployment.update({
        where: { id: existing.id },
        data: {
          status: "DEPLOYED",
          pausedAt: null,
          retiredAt: null,
          displayName: displayName?.trim() !== undefined ? displayName.trim() : existing.displayName,
          configuration: configuration ? JSON.stringify({ ...storedAgentSettings(existing.configuration), ...configuration }) : existing.configuration,
        },
      });
    }

    return await tx.agentDeployment.create({
      data: {
        workspaceId,
        agentDefinitionId: definition.id,
        entitlementId: entitlement.id,
        deployedById: userId,
        status: "DEPLOYED",
        displayName: displayName?.trim() || null,
        configuration: configuration ? JSON.stringify(configuration) : null,
      },
    });
  });

  return formatDeploymentViewModel({ ...deployment, agentDefinition: definition });
}

/**
 * Pauses an active agent deployment.
 */
export async function pauseDeployment(
  workspaceId: string,
  deploymentId: string,
  userId: string,
  db = nexusDb
): Promise<AgentDeploymentViewModel> {
  const { workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.status !== "ACTIVE") throw new AgentServiceError("Restore the workspace before editing agents.", 409);

  const deployment = await db.agentDeployment.findFirst({
    where: { id: deploymentId, workspaceId },
    include: { agentDefinition: true },
  });

  if (!deployment) {
    throw new AgentServiceError("Deployment not found in this workspace", 404);
  }

  if (deployment.status === "RETIRED") {
    throw new AgentServiceError("Cannot pause a retired deployment", 400);
  }

  const updated = await db.agentDeployment.update({
    where: { id: deployment.id },
    data: {
      status: "PAUSED",
      pausedAt: new Date(),
    },
    include: { agentDefinition: true },
  });

  return formatDeploymentViewModel(updated);
}

/**
 * Resumes a paused agent deployment.
 */
export async function resumeDeployment(
  workspaceId: string,
  deploymentId: string,
  userId: string,
  db = nexusDb
): Promise<AgentDeploymentViewModel> {
  await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);

  const workspace = await db.workspace.findUnique({
    where: { id: workspaceId },
  });

  if (!workspace || workspace.status === "ARCHIVED") {
    throw new AgentServiceError("Cannot resume agents in an archived workspace", 400);
  }

  const deployment = await db.agentDeployment.findFirst({
    where: { id: deploymentId, workspaceId },
    include: { agentDefinition: true, entitlement: true },
  });

  if (!deployment) {
    throw new AgentServiceError("Deployment not found in this workspace", 404);
  }

  if (deployment.agentDefinition.status !== "ACTIVE") {
    throw new AgentServiceError("Agent definition is no longer active", 400);
  }

  if (deployment.status === "RETIRED") {
    throw new AgentServiceError("Redeploy a retired agent from the catalogue.", 400);
  }
  if (!hasActiveAgentAccess(deployment)) {
    throw new AgentServiceError("Entitlement is not active; cannot resume deployment", 403);
  }

  const updated = await db.agentDeployment.update({
    where: { id: deployment.id },
    data: {
      status: "DEPLOYED",
      pausedAt: null,
    },
    include: { agentDefinition: true },
  });

  return formatDeploymentViewModel(updated);
}

/**
 * Retires an agent deployment (removes it from active workforce while retaining historical configuration).
 */
export async function retireDeployment(
  workspaceId: string,
  deploymentId: string,
  userId: string,
  db = nexusDb
): Promise<void> {
  const { workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.status !== "ACTIVE") throw new AgentServiceError("Restore the workspace before editing agents.", 409);

  const deployment = await db.agentDeployment.findFirst({
    where: { id: deploymentId, workspaceId },
  });

  if (!deployment) {
    throw new AgentServiceError("Deployment not found in this workspace", 404);
  }

  await db.agentDeployment.update({
    where: { id: deployment.id },
    data: {
      status: "RETIRED",
      retiredAt: new Date(),
    },
  });
}

/**
 * Ensures the default starter workforce (modern intelligent agents including social media, code, research)
 * is provisioned and deployed for a workspace.
 */
export async function ensureDefaultStarterWorkforce(
  workspaceId: string,
  userId: string,
  db = nexusDb
): Promise<AgentDeploymentViewModel[]> {
  const { workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.status !== "ACTIVE") throw new AgentServiceError("Restore this workspace before adding agents.", 409);
  await provisionMissingAgents(workspaceId, userId, db, "system_starter");
  return getWorkspaceWorkforce(workspaceId, userId, db);
}

/**
 * Only the workspace owner or admin can provision new agents. A refresh never
 * changes an existing deployment or grant, even when every agent was retired.
 */
export async function getWorkspaceWorkforce(
  workspaceId: string,
  userId: string,
  db = nexusDb,
  autoProvision = false
): Promise<AgentDeploymentViewModel[]> {
  const { member, workspace } = await requireWorkspaceAccess(userId, workspaceId);
  if (autoProvision && workspace.status === "ACTIVE" && ["OWNER", "ADMIN"].includes(member.role)) {
    await provisionMissingAgents(workspaceId, userId, db, "system_update");
  }

  const deployments = await db.agentDeployment.findMany({
    where: { workspaceId, status: { in: ["DEPLOYED", "PAUSED"] } },
    include: { agentDefinition: true, entitlement: true },
    orderBy: { deployedAt: "asc" },
  });
  return deployments.filter(hasActiveAgentAccess).map(formatDeploymentViewModel);
}

/**
 * Helpers that belong to one trade pack. They are never added to a workspace automatically: the
 * owner or an admin adds one from the pack's own page, and only while that pack is switched on.
 */
export const PACK_ONLY_AGENT_KEYS = ["property_agent_assistant"] as const;

/** Adds a pack's helper to the team (owner or admin). The caller checks the pack is on first. */
export async function addPackAgent(workspaceId: string, userId: string, agentKey: (typeof PACK_ONLY_AGENT_KEYS)[number], db = nexusDb): Promise<AgentDeploymentViewModel> {
  const { workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.status !== "ACTIVE") throw new AgentServiceError("Restore the workspace before adding agents.", 409);
  await seedAgentDefinitions(db);
  const def = await db.agentDefinition.findFirst({ where: { key: agentKey, status: "ACTIVE" } });
  if (!def || !agentAvailable(def.key)) throw new AgentServiceError("That helper is not available.", 404);
  await db.agentEntitlement.upsert({
    where: { workspaceId_agentDefinitionId: { workspaceId, agentDefinitionId: def.id } },
    create: { workspaceId, agentDefinitionId: def.id, status: "ACTIVE", source: "CUSTOM_QUOTE", grantedBy: "trade_pack", grantedAt: new Date(), startsAt: new Date(), notes: "Included with a NEXUS trade pack" },
    // Only an authorized grant can restore access after a revocation.
    update: {},
  });
  return deployAgent(workspaceId, def.id, userId, undefined, undefined, db);
}

/**
 * Agents added to the catalogue by an app update reach existing workspaces:
 * deploys every ACTIVE definition that has no deployment row in this workspace.
 * Agents the user paused or retired keep their status. Returns how many were added.
 */
export async function deployNewCatalogueAgents(workspaceId: string, userId: string, db = nexusDb): Promise<number> {
  const { workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  if (workspace.status !== "ACTIVE") return 0;
  return provisionMissingAgents(workspaceId, userId, db, "system_update");
}

async function provisionMissingAgents(
  workspaceId: string, userId: string, db: typeof nexusDb, grantedBy: "system_starter" | "system_update"
): Promise<number> {
  await seedAgentDefinitions(db);
  const definitions = await db.agentDefinition.findMany({
    where: {
      status: "ACTIVE",
      key: { notIn: [...PACK_ONLY_AGENT_KEYS] },
      deployments: { none: { workspaceId } },
    },
  });
  const missing = definitions.filter(def => agentAvailable(def.key));
  if (!missing.length) return 0;

  // Serialize concurrent first loads. A second request sees the first request's
  // rows inside the transaction instead of partially provisioning a duplicate team.
  return retryInitialization(() => db.$transaction(async tx => {
    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId, status: "ACTIVE", members: { some: { userId, status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] } } } },
      select: { type: true },
    });
    if (!workspace) return 0;
    const existing = await tx.agentDeployment.findMany({ where: { workspaceId }, select: { agentDefinitionId: true } });
    const deployed = new Set(existing.map(d => d.agentDefinitionId));
    const eligible = missing.filter(def => !deployed.has(def.id) &&
      (def.workspaceType === "BOTH" || def.workspaceType === workspace.type));
    if (!eligible.length) return 0;

    const grants = await tx.agentEntitlement.findMany({
      where: { workspaceId, agentDefinitionId: { in: eligible.map(def => def.id) } },
    });
    const byDefinition = new Map(grants.map(grant => [grant.agentDefinitionId, grant]));
    const ungranted = eligible.filter(def => !byDefinition.has(def.id));
    if (ungranted.length) {
      const now = new Date();
      const created = await tx.agentEntitlement.createManyAndReturn({
        data: ungranted.map(def => ({
          workspaceId, agentDefinitionId: def.id, status: "ACTIVE", source: "CUSTOM_QUOTE",
          grantedBy, grantedAt: now, startsAt: now, notes: "Included with the NEXUS workforce",
        })),
      });
      for (const grant of created) byDefinition.set(grant.agentDefinitionId, grant);
    }
    const deployments: Prisma.AgentDeploymentCreateManyInput[] = [];
    for (const def of eligible) {
      const grant = byDefinition.get(def.id);
      if (!grant || currentEntitlement(grant) !== "ACTIVE") continue;
      deployments.push({
        workspaceId, agentDefinitionId: def.id, entitlementId: grant.id,
        deployedById: userId, displayName: def.name, status: "DEPLOYED",
      });
    }
    return deployments.length ? (await tx.agentDeployment.createMany({ data: deployments })).count : 0;
  }, initializationTimeouts));
}

/** The phone and workspace tools need names and readiness only. Never query configuration or instructions here. */
export async function getAvailableAgentSummaries(workspaceId: string, includePaused = false) {
  const deployments = await nexusDb.agentDeployment.findMany({
    where: {
      workspaceId,
      status: includePaused ? { in: ["DEPLOYED", "PAUSED"] } : "DEPLOYED",
      workspace: { status: "ACTIVE" },
      agentDefinition: { status: "ACTIVE" },
      entitlement: { status: "ACTIVE" },
    },
    select: {
      workspaceId: true,
      agentDefinitionId: true,
      status: true,
      displayName: true,
      entitlement: true,
      agentDefinition: { select: { key: true, name: true, shortDescription: true, status: true } },
    },
  });
  return deployments.filter(hasActiveAgentAccess).map(d => ({
    key: d.agentDefinition.key,
    name: d.displayName || d.agentDefinition.name,
    description: d.agentDefinition.shortDescription,
    active: d.status === "DEPLOYED",
  }));
}

/**
 * Foundation for Phase 04 NEXUS Router:
 * Returns strictly operational deployments (DEPLOYED, ACTIVE definition, ACTIVE entitlement).
 */
export async function getOperationalAgents(
  workspaceId: string,
  db = nexusDb
) {
  const deployments = await db.agentDeployment.findMany({
    where: {
      workspaceId,
      status: "DEPLOYED",
      agentDefinition: { status: "ACTIVE" },
      entitlement: { status: "ACTIVE" },
      workspace: { status: "ACTIVE" },
    },
    include: {
      agentDefinition: true,
      entitlement: true,
    },
  });

  return deployments.filter(hasActiveAgentAccess).map(d => ({
    deploymentId: d.id,
    agentKey: d.agentDefinition.key,
    name: d.displayName || d.agentDefinition.name,
    category: d.agentDefinition.category,
    role: d.agentDefinition.shortDescription,
    capabilities: agentCapabilities(d.agentDefinition.capabilities),
    configuration: publicAgentSettings(d.configuration) ?? {},
  }));
}

function formatDeploymentViewModel(d: Prisma.AgentDeploymentGetPayload<{ include: { agentDefinition: true } }>): AgentDeploymentViewModel {
  return {
    id: d.id,
    workspaceId: d.workspaceId,
    agentDefinitionId: d.agentDefinitionId,
    agentKey: d.agentDefinition.key,
    name: d.agentDefinition.name,
    displayName: d.agentDefinition.key === "social_media" && d.displayName === "NEXUS Social Media"
      ? d.agentDefinition.name : d.displayName,
    role: d.agentDefinition.shortDescription,
    status: d.status,
    category: d.agentDefinition.category,
    capabilities: agentCapabilities(d.agentDefinition.capabilities),
    visualSignature: d.agentDefinition.visualSignature,
    deployedAt: d.deployedAt.toISOString(),
    pausedAt: d.pausedAt ? d.pausedAt.toISOString() : null,
    configuration: publicAgentSettings(d.configuration),
  };
}
