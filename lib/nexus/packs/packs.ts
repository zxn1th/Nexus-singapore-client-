import { prisma } from "../../prisma";
import { requireWorkspaceRole } from "../../workspaces/authorization";
import { INTERIOR_DESIGN_PACK } from "./interior-design";
import { RENOVATION_CONTRACTOR_PACK } from "./renovation-contractor";
import { PROPERTY_AGENT_PACK } from "./property-agent";
import { CAR_WORKSHOP_PACK } from "./car-workshop";
import { CAR_DEALER_PACK } from "./car-dealer";
import { INSURANCE_AGENT_PACK } from "./insurance-agent";
import { BARBER_PACK } from "./barber";
import type { PackJob, TradePackDefinition } from "./types";

/**
 * Trade packs: the list of packs, the on/off switch per workspace, and the extra agent rules a
 * switched-on pack adds. Packs are included in the NEXUS plan; there is no separate price.
 * Packs are listed in the order the page shows them. Site Safety is not in this list: it has its
 * own page and its own switch.
 */

export const TRADE_PACKS: readonly TradePackDefinition[] = [INTERIOR_DESIGN_PACK, RENOVATION_CONTRACTOR_PACK, PROPERTY_AGENT_PACK, CAR_WORKSHOP_PACK, CAR_DEALER_PACK, INSURANCE_AGENT_PACK, BARBER_PACK];

/** Only these roles can switch a pack on or off (same as the Site Safety pack). */
export const PACK_MANAGER_ROLES = ["OWNER", "ADMIN", "MANAGER"] as const;

export class PackInputError extends Error {
  /** Shown to the user as a "check your input" error by the API layer. */
  statusCode = 400;
}

import { packAvailable } from "../product-profile";

export function getPackDefinition(packKey: string): TradePackDefinition | undefined {
  return TRADE_PACKS.find((p) => p.key === packKey);
}

/** Agent keys that do a job (the main one first). */
export function jobAgentKeys(job: PackJob): string[] {
  return [job.agentKey, ...(job.alsoWorksWith || [])];
}

export interface PackJobView extends PackJob {
  /** True when an agent that can do this job is running in the workspace. */
  agentReady: boolean;
}

export interface PackView extends Omit<TradePackDefinition, "jobs" | "agents" | "context" | "rules"> {
  enabled: boolean;
  /** Empty while the pack is off: the jobs only show when it is on. */
  jobs: PackJobView[];
  /** Names of the jobs, shown even while the pack is off so the user knows what they get. */
  jobTitles: string[];
}

export async function enabledPackKeys(workspaceId: string): Promise<string[]> {
  const rows = await prisma.tradePackSettings.findMany({ where: { workspaceId, enabled: true }, select: { packKey: true } });
  const known = new Set(TRADE_PACKS.map((p) => p.key));
  return rows.map((r) => r.packKey).filter((k) => known.has(k) && packAvailable(k));
}

async function runningAgentKeys(workspaceId: string): Promise<Set<string>> {
  const rows = await prisma.agentDeployment.findMany({
    where: { workspaceId, status: "DEPLOYED" },
    select: { agentDefinition: { select: { key: true } } },
  });
  return new Set(rows.map((r) => r.agentDefinition.key));
}

function packView(def: TradePackDefinition, enabled: boolean, running: Set<string>): PackView {
  // The agent rules stay on the server side; the page gets what the user reads.
  return {
    key: def.key,
    name: def.name,
    oneLine: def.oneLine,
    templates: def.templates,
    checklists: def.checklists,
    notIncluded: def.notIncluded,
    dataNote: def.dataNote,
    enabled,
    jobTitles: def.jobs.map((j) => j.title),
    jobs: enabled ? def.jobs.map((j) => ({ ...j, agentReady: jobAgentKeys(j).some((k) => running.has(k)) })) : [],
  };
}

/** Every pack, whether it is on in this workspace, and (when on) its jobs. */
export async function listPacks(workspaceId: string): Promise<PackView[]> {
  const [on, running] = await Promise.all([enabledPackKeys(workspaceId), runningAgentKeys(workspaceId)]);
  return TRADE_PACKS.filter((def) => packAvailable(def.key)).map((def) => packView(def, on.includes(def.key), running));
}

/** Switches one pack on or off. Owners, admins and managers only. */
export async function setPackEnabled(workspaceId: string, userId: string, packKey: string, enabled: boolean): Promise<PackView[]> {
  await requireWorkspaceRole(userId, workspaceId, [...PACK_MANAGER_ROLES]);
  if (!getPackDefinition(packKey) || !packAvailable(packKey)) throw new PackInputError("NEXUS does not have that pack.");
  await prisma.tradePackSettings.upsert({
    where: { workspaceId_packKey: { workspaceId, packKey } },
    create: { workspaceId, packKey, enabled, enabledBy: userId },
    update: { enabled, enabledBy: userId },
  });
  return listPacks(workspaceId);
}

/**
 * The extra instructions switched-on packs add for this agent, or "" when none apply.
 * Never throws: an agent run must not fail because the pack settings could not be read.
 */
export async function packRulesForAgent(workspaceId: string, agentKey: string | undefined): Promise<string> {
  if (!workspaceId || !agentKey) return "";
  try {
    const on = await enabledPackKeys(workspaceId);
    return packRulesText(on, agentKey);
  } catch (err: unknown) {
    console.warn(`[NEXUS Packs] Could not read trade packs for ${agentKey}: ${err instanceof Error ? err.message : String(err)}`);
    return "";
  }
}

/** The rules text for these switched-on pack keys and this agent (pure, for tests and the runner). */
export function packRulesText(enabledKeys: string[], agentKey: string): string {
  const blocks = TRADE_PACKS.filter((p) => enabledKeys.includes(p.key) && p.agents.includes(agentKey)).map(
    (p) => `${p.name.toUpperCase()} (switched on by the owner)\n${p.context}\n${p.rules.map((r) => `- ${r}`).join("\n")}`
  );
  return blocks.join("\n\n");
}
