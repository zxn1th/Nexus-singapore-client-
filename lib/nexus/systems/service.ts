import { prisma } from "../../prisma";
import { requireWorkspaceAccess, requireWorkspaceRole } from "../../workspaces/authorization";
import { addDays, sgToday } from "../invoices/invoices";
import { mondayOf } from "../money/chaser-rules";
import { readKpis } from "./kpis";
import { handoffsBySystem, type FinderHandoffView } from "../product-finder/service";
import { systemLines, type ReaSystemKey } from "../real-estate/rules";
import { packOn as realEstatePackOn, readCounts as realEstateCounts } from "../real-estate/service";
import {
  NEEDS_YOU_KPIS,
  PDPA_ITEMS,
  PDPA_PERIOD,
  SYSTEMS,
  SetupAnswers,
  defaultText,
  isSystemKey,
  ownerRoleFor,
  parseSystemText,
  routinesBrief,
  startHereSystems,
  systemDef,
  type KpiView,
  type SetupAnswersValue,
  type SystemKey,
  type SystemText,
  type TryIt,
} from "./rules";

/**
 * Business Systems: read and save the 8 parts, tick the weekly checklist and the PDPA list.
 * Who can do what (Owner's decision, 28 Nov): any member can tick; only the workspace owner or
 * an admin can set up, edit, or change the Monday brief switch. Business workspaces only.
 * Everything stays on this PC.
 */

export const SYSTEMS_EDITOR_ROLES = ["OWNER", "ADMIN"] as const;

export class SystemsInputError extends Error {
  statusCode = 400;
}
export class SystemsNotForPersonalError extends Error {
  statusCode = 409;
  constructor() {
    super("Business Systems is for business workspaces. Open one of your business workspaces to use it.");
  }
}

export interface SystemCardView {
  key: SystemKey;
  name: string;
  plain: string;
  icon: string;
  support: boolean;
  text: SystemText;
  editedByUser: boolean;
  startHere: boolean;
  needsYou: boolean;
  routineDone: number;
  checked: string[];
  kpis: KpiView[];
  tryIts: Array<TryIt & { missing: boolean }>;
  footer: string;
  /** What Product Finder sent to this part ("Send to Business Systems"). Empty unless something was sent. */
  fromFinder: FinderHandoffView[];
  /** Lines from Real Estate Automator, counted from its real rows. Empty unless the Property Agent Pack is on. */
  fromRealEstate: string[];
}

/** What Real Estate Automator feeds each part, or null when the Property Agent Pack is off. Never breaks the page. */
async function realEstateLines(workspaceId: string, now: Date): Promise<Record<ReaSystemKey, string[]> | null> {
  try {
    if (!(await realEstatePackOn(workspaceId))) return null;
    return systemLines((await realEstateCounts(workspaceId, now)).counts);
  } catch {
    return null;
  }
}

export interface SystemsPageView {
  workspaceType: string;
  canEdit: boolean;
  setUp: boolean;
  weekStart: string;
  profile: {
    draftSource: string;
    briefOn: boolean;
    answers: Partial<SetupAnswersValue>;
    /** The morning brief itself is on (BriefSettings.enabled): the Monday section only reaches users who have it. */
    morningBriefOn: boolean;
  } | null;
  totals: { done: number; total: number };
  systems: SystemCardView[];
  pdpa: Array<{ id: string; text: string; done: boolean }>;
}

const parseJson = <T>(text: string | null | undefined, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

function weekStartOf(now: Date): string {
  return mondayOf(sgToday(now));
}

async function workspaceType(workspaceId: string): Promise<string> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { type: true } });
  return ws?.type || "BUSINESS";
}

async function requireBusiness(workspaceId: string): Promise<void> {
  if ((await workspaceType(workspaceId)) === "PERSONAL") throw new SystemsNotForPersonalError();
}

async function requireEditor(userId: string, workspaceId: string): Promise<void> {
  await requireWorkspaceRole(userId, workspaceId, [...SYSTEMS_EDITOR_ROLES]);
  await requireBusiness(workspaceId);
}

function rowToText(row: { purpose: string; inputsJson: string; outputsJson: string; ownerRole: string; routineJson: string }): SystemText {
  return {
    purpose: row.purpose,
    inputs: parseJson(row.inputsJson, []),
    outputs: parseJson(row.outputsJson, []),
    ownerRole: row.ownerRole,
    routine: parseJson(row.routineJson, []),
  };
}

function textToRow(text: SystemText) {
  return {
    purpose: text.purpose,
    inputsJson: JSON.stringify(text.inputs),
    outputsJson: JSON.stringify(text.outputs),
    ownerRole: text.ownerRole,
    routineJson: JSON.stringify(text.routine),
  };
}

/** Helpers that a Try it chat button needs and that are not deployed in this workspace. */
async function missingHelpers(workspaceId: string): Promise<Set<string>> {
  const keys = [...new Set(SYSTEMS.flatMap((s) => s.tryIts.map((t) => t.agentKey).filter((k): k is string => Boolean(k))))];
  const deployed = await prisma.agentDeployment.findMany({
    where: { workspaceId, status: "DEPLOYED", agentDefinition: { key: { in: keys } } },
    select: { agentDefinition: { select: { key: true } } },
  });
  const have = new Set(deployed.map((d) => d.agentDefinition.key));
  return new Set(keys.filter((k) => !have.has(k)));
}

/** Everything the page shows. Any member can read it. */
export async function getSystemsPage(userId: string, workspaceId: string, now = new Date()): Promise<SystemsPageView> {
  const access = await requireWorkspaceAccess(userId, workspaceId);
  const type = await workspaceType(workspaceId);
  const canEdit = (SYSTEMS_EDITOR_ROLES as readonly string[]).includes(access.member.role);
  const weekStart = weekStartOf(now);
  if (type === "PERSONAL") return { workspaceType: type, canEdit, setUp: false, weekStart, profile: null, totals: { done: 0, total: 0 }, systems: [], pdpa: [] };

  const [profile, rows, checks, brief, finder, realEstate] = await Promise.all([
    prisma.businessSystemsProfile.findUnique({ where: { workspaceId } }),
    prisma.businessSystem.findMany({ where: { workspaceId } }),
    prisma.systemCheck.findMany({ where: { workspaceId, period: { in: [weekStart, PDPA_PERIOD] } }, select: { systemKey: true, itemId: true, period: true } }),
    prisma.briefSettings.findUnique({ where: { workspaceId }, select: { enabled: true } }).catch(() => null),
    handoffsBySystem(workspaceId),
    realEstateLines(workspaceId, now),
  ]);
  const setUp = Boolean(profile) && rows.length > 0;
  const answers = parseJson<Partial<SetupAnswersValue>>(profile?.answersJson, {});
  const startHere = new Set(startHereSystems(answers.timeSinks));
  const [kpis, missing] = setUp ? await Promise.all([readKpis(workspaceId, now), missingHelpers(workspaceId)]) : [null, new Set<string>()];
  const byKey = new Map(rows.map((r) => [r.systemKey, r]));

  let done = 0;
  let total = 0;
  const systems: SystemCardView[] = SYSTEMS.map((def) => {
    const row = byKey.get(def.key);
    const text = row ? rowToText(row) : defaultText(def.key);
    const ids = new Set(text.routine.map((i) => i.id));
    const checked = checks.filter((c) => c.systemKey === def.key && c.period === weekStart && ids.has(c.itemId)).map((c) => c.itemId);
    done += checked.length;
    total += text.routine.length;
    const cardKpis = kpis ? def.kpis.map((id) => kpis[id]) : [];
    const needsId = NEEDS_YOU_KPIS[def.key];
    const needs = needsId && kpis ? kpis[needsId] : undefined;
    const packsOn = kpis?.["product.packsOn"]?.count ?? 0;
    return {
      key: def.key,
      name: def.name,
      plain: def.plain,
      icon: def.icon,
      support: def.support,
      text,
      editedByUser: Boolean(row?.editedByUser),
      startHere: startHere.has(def.key),
      needsYou: Boolean(needs && needs.state === "live" && (needs.count || 0) > 0),
      routineDone: checked.length,
      checked,
      kpis: cardKpis,
      tryIts: def.tryIts.map((t) => ({
        ...t,
        // No trade pack on yet: the same button picks one.
        label: def.key === "product" && t.id === "packs" && packsOn === 0 ? "Pick a trade pack" : t.label,
        missing: Boolean(t.agentKey && missing.has(t.agentKey)),
      })),
      footer: def.footer,
      fromFinder: finder[def.key] || [],
      fromRealEstate: realEstate?.[def.key as ReaSystemKey] || [],
    };
  });
  const pdpaDone = new Set(checks.filter((c) => c.systemKey === "legal" && c.period === PDPA_PERIOD).map((c) => c.itemId));
  return {
    workspaceType: type,
    canEdit,
    setUp,
    weekStart,
    profile: profile ? { draftSource: profile.draftSource, briefOn: profile.briefOn, answers, morningBriefOn: Boolean(brief?.enabled) } : null,
    totals: { done, total },
    systems,
    pdpa: PDPA_ITEMS.map((i) => ({ ...i, done: pdpaDone.has(i.id) })),
  };
}

/**
 * Writes all 8 parts. `texts` holds a drafted text per part (AI); any part missing from it uses the
 * standard text. Ticks are kept: routine item ids follow the same m1, m2, ... scheme.
 */
export async function writeSystems(
  userId: string,
  workspaceId: string,
  opts: {
    answers?: SetupAnswersValue;
    texts?: Partial<Record<SystemKey, SystemText>>;
    source: "AI" | "DEFAULT";
    now?: Date;
    /** "Draft again": parts the user has edited keep their text. */
    keepEdited?: boolean;
  }
): Promise<void> {
  await requireEditor(userId, workspaceId);
  const now = opts.now || new Date();
  const ownerRole = ownerRoleFor(opts.answers?.team);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.businessSystemsProfile.findUnique({ where: { workspaceId } });
    const answersJson = opts.answers ? JSON.stringify(opts.answers) : existing?.answersJson || "{}";
    await tx.businessSystemsProfile.upsert({
      where: { workspaceId },
      create: { workspaceId, answersJson, draftedAt: now, draftedBy: userId, draftSource: opts.source },
      update: { answersJson, draftedAt: now, draftedBy: userId, draftSource: opts.source },
    });
    const edited = opts.keepEdited
      ? new Set((await tx.businessSystem.findMany({ where: { workspaceId, editedByUser: true }, select: { systemKey: true } })).map((r) => r.systemKey))
      : new Set<string>();
    for (const def of SYSTEMS) {
      if (edited.has(def.key)) continue;
      const text = opts.texts?.[def.key] || defaultText(def.key, ownerRole);
      const data = { ...textToRow(text), draftJson: JSON.stringify(text), editedByUser: false };
      await tx.businessSystem.upsert({
        where: { workspaceId_systemKey: { workspaceId, systemKey: def.key } },
        create: { workspaceId, systemKey: def.key, ...data },
        update: data,
      });
    }
  });
}

/** "Use the standard version": all 8 parts from the built-in text, no AI. */
export async function applyStandardVersion(userId: string, workspaceId: string, answers?: SetupAnswersValue): Promise<void> {
  await writeSystems(userId, workspaceId, { source: "DEFAULT", answers });
}

/** Saves the setup answers on their own (after each step, so closing the window loses nothing). */
export async function saveAnswers(userId: string, workspaceId: string, raw: unknown): Promise<SetupAnswersValue> {
  await requireEditor(userId, workspaceId);
  const answers = SetupAnswers.parse(raw);
  await prisma.businessSystemsProfile.upsert({
    where: { workspaceId },
    create: { workspaceId, answersJson: JSON.stringify(answers) },
    update: { answersJson: JSON.stringify(answers) },
  });
  return answers;
}

function requireKey(key: string): SystemKey {
  if (!isSystemKey(key)) throw new SystemsInputError("NEXUS does not have that part.");
  return key;
}

async function requireRow(workspaceId: string, key: SystemKey) {
  const row = await prisma.businessSystem.findUnique({ where: { workspaceId_systemKey: { workspaceId, systemKey: key } } });
  if (!row) throw new SystemsInputError("Set up your Business Systems first.");
  return row;
}

/** "Edit this system" > Save. The links may only point at real parts; the numbers can't be edited. */
export async function saveSystem(userId: string, workspaceId: string, systemKey: string, raw: unknown): Promise<SystemText> {
  await requireEditor(userId, workspaceId);
  const key = requireKey(systemKey);
  await requireRow(workspaceId, key);
  const text = parseSystemText(raw);
  await prisma.businessSystem.update({ where: { workspaceId_systemKey: { workspaceId, systemKey: key } }, data: { ...textToRow(text), editedByUser: true } });
  return text;
}

/** "Go back to NEXUS's draft". */
export async function revertSystem(userId: string, workspaceId: string, systemKey: string): Promise<SystemText> {
  await requireEditor(userId, workspaceId);
  const key = requireKey(systemKey);
  const row = await requireRow(workspaceId, key);
  const draft = parseJson<SystemText | null>(row.draftJson, null);
  const text = draft ? parseSystemText(draft) : defaultText(key);
  await prisma.businessSystem.update({ where: { id: row.id }, data: { ...textToRow(text), editedByUser: false } });
  return text;
}

/** Tick or untick. Any member. `list` is the weekly checklist or the PDPA starter list (Legal only). */
export async function setCheck(
  userId: string,
  workspaceId: string,
  input: { systemKey: string; itemId: string; list: "week" | "pdpa"; done: boolean },
  now = new Date()
): Promise<{ done: boolean }> {
  await requireWorkspaceAccess(userId, workspaceId);
  await requireBusiness(workspaceId);
  const key = requireKey(input.systemKey);
  let period: string;
  if (input.list === "pdpa") {
    if (key !== "legal" || !PDPA_ITEMS.some((i) => i.id === input.itemId)) throw new SystemsInputError("That item is not on the PDPA list.");
    period = PDPA_PERIOD;
  } else {
    const row = await requireRow(workspaceId, key);
    if (!rowToText(row).routine.some((i) => i.id === input.itemId)) throw new SystemsInputError("That item is no longer on this checklist. Press Refresh.");
    period = weekStartOf(now);
  }
  const where = { workspaceId_systemKey_itemId_period: { workspaceId, systemKey: key, itemId: input.itemId, period } };
  if (input.done) {
    await prisma.systemCheck.upsert({ where, create: { workspaceId, systemKey: key, itemId: input.itemId, period, doneBy: userId, doneAt: now }, update: {} });
  } else {
    await prisma.systemCheck.deleteMany({ where: { workspaceId, systemKey: key, itemId: input.itemId, period } });
  }
  return { done: input.done };
}

/** "Put this checklist in my Monday brief". */
export async function setBriefOn(userId: string, workspaceId: string, on: boolean): Promise<boolean> {
  await requireEditor(userId, workspaceId);
  const profile = await prisma.businessSystemsProfile.findUnique({ where: { workspaceId } });
  if (!profile) throw new SystemsInputError("Set up your Business Systems first.");
  await prisma.businessSystemsProfile.update({ where: { workspaceId }, data: { briefOn: on } });
  return on;
}

/**
 * The Monday brief part, or null when Business Systems is not set up here, or its
 * "Put this checklist in my Monday brief" switch is off. Counts last week's ticks (Monday to Sunday).
 */
export async function mondayRoutines(workspaceId: string, now = new Date()): Promise<ReturnType<typeof routinesBrief> | null> {
  const profile = await prisma.businessSystemsProfile.findUnique({ where: { workspaceId }, select: { briefOn: true, answersJson: true } });
  if (!profile?.briefOn) return null;
  const rows = await prisma.businessSystem.findMany({ where: { workspaceId } });
  if (rows.length === 0) return null;
  const thisWeek = weekStartOf(now);
  const lastWeek = addDays(thisWeek, -7);
  // Set up this week (Singapore): there is no "last week" to count yet.
  const setUpOn = sgToday(new Date(Math.min(...rows.map((r) => r.createdAt.getTime()))));
  const firstWeek = setUpOn >= thisWeek;
  const startHere = new Set<string>(startHereSystems(parseJson<Partial<SetupAnswersValue>>(profile.answersJson, {}).timeSinks));
  const checks = firstWeek ? [] : await prisma.systemCheck.findMany({ where: { workspaceId, period: lastWeek }, select: { systemKey: true, itemId: true } });
  const byKey = new Map(rows.map((r) => [r.systemKey, r]));
  const parts = SYSTEMS.filter((d) => byKey.has(d.key)).map((def) => {
    const ids = new Set(rowToText(byKey.get(def.key)!).routine.map((i) => i.id));
    return { name: def.name, total: ids.size, done: checks.filter((c) => c.systemKey === def.key && ids.has(c.itemId)).length, startHere: startHere.has(def.key) };
  });
  return routinesBrief(parts, { firstWeek });
}

export { systemDef };
