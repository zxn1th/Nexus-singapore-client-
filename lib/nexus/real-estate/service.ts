import { prisma } from "../../prisma";
import { requireWorkspaceAccess, requireWorkspaceRole } from "../../workspaces/authorization";
import { enabledPackKeys } from "../packs/packs";
import {
  AgentProfile,
  DEFAULT_SCORING,
  LEAD_SOURCES,
  LeadInput,
  LeadPatch,
  ListingInput,
  MAX_LEADS,
  MAX_LISTINGS,
  PACK_KEY,
  PAYMENTS,
  PAYMENT_LABEL,
  PROPERTY_TYPE_LABEL,
  PURPOSE_LABEL,
  ReaBlockedError,
  ReaInputError,
  SOURCE_LABEL,
  STATUS_LABEL,
  ScoringRules,
  SettingsInput,
  TIMELINE_LABEL,
  commissionEstimate,
  contactBlock,
  matchListings,
  mondayOf,
  addDays,
  needsConsentTick,
  nextQuestion,
  normaliseEmail,
  normalisePhone,
  scoreLead,
  sgDay,
  systemLines,
  toCsv,
  type AgentProfileValue,
  type Band,
  type LeadFacts,
  type LeadSource,
  type ListingFacts,
  type ListingMatch,
  type Payment,
  type PropertyType,
  type Purpose,
  type QuestionKey,
  type ReaCounts,
  type ReaSystemKey,
  type ScoreResult,
  type ScoringRulesValue,
  type Timeline,
} from "./rules";

/**
 * Real Estate Automator: leads, listings, settings and the dashboard. Part of the Property Agent
 * Pack: every call needs the pack switched on in a business workspace.
 * Who can do what (Owner's decision, 6 Dec 2026): any member works leads, chats, books visits and
 * approves messages; only the workspace owner or an admin changes the rules, the commission rate,
 * the agent profile, loads or removes DEMO data and reads Gmail. Everything stays on this PC.
 */

export const REA_MANAGER_ROLES = ["OWNER", "ADMIN"] as const;

export class ReaPackOffError extends Error {
  statusCode = 409;
  constructor() {
    super("Switch on the Property Agent Pack to use Real Estate Automator.");
  }
}
/** Something only the owner or an admin may do. */
export class ReaManagerOnlyError extends Error {
  statusCode = 403;
}
export class ReaNotFoundError extends Error {
  statusCode = 404;
}

export const parseJson = <T>(text: string | null | undefined, fallback: T): T => {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
};

export async function packOn(workspaceId: string): Promise<boolean> {
  return (await enabledPackKeys(workspaceId)).includes(PACK_KEY);
}

export interface ReaAccess {
  userId: string;
  workspaceId: string;
  canManage: boolean;
}
/** Any member of a workspace with the pack on. */
export async function requireRea(userId: string, workspaceId: string): Promise<ReaAccess> {
  const access = await requireWorkspaceAccess(userId, workspaceId);
  if (!(await packOn(workspaceId))) throw new ReaPackOffError();
  return { userId, workspaceId, canManage: (REA_MANAGER_ROLES as readonly string[]).includes(access.member.role) };
}
/** The workspace owner or an admin, with the pack on. */
export async function requireReaManager(userId: string, workspaceId: string): Promise<ReaAccess> {
  await requireWorkspaceRole(userId, workspaceId, [...REA_MANAGER_ROLES]);
  if (!(await packOn(workspaceId))) throw new ReaPackOffError();
  return { userId, workspaceId, canManage: true };
}

// ---------------------------------------------------------------- settings

export interface ReaSettingsView {
  scoring: ScoringRulesValue;
  commissionRate: number | null;
  profile: AgentProfileValue;
  extraAgents: string[];
}

export async function readSettings(workspaceId: string): Promise<ReaSettingsView> {
  const row = await prisma.reaSettings.findUnique({ where: { workspaceId } });
  const scoring = ScoringRules.safeParse(parseJson(row?.scoringJson, null));
  const profile = AgentProfile.safeParse(parseJson(row?.profileJson, {}));
  return {
    scoring: scoring.success ? scoring.data : DEFAULT_SCORING,
    commissionRate: row?.commissionRate ?? null,
    profile: profile.success ? profile.data : AgentProfile.parse({}),
    extraAgents: parseJson<string[]>(row?.extraAgentsJson, []).filter((n) => typeof n === "string"),
  };
}

export async function saveSettings(userId: string, workspaceId: string, raw: unknown): Promise<ReaSettingsView> {
  await requireReaManager(userId, workspaceId);
  const input = SettingsInput.parse(raw);
  const current = await readSettings(workspaceId);
  const next: ReaSettingsView = {
    scoring: input.scoring ?? current.scoring,
    commissionRate: input.commissionRate === undefined ? current.commissionRate : input.commissionRate,
    profile: input.profile ?? current.profile,
    extraAgents: input.extraAgents ? [...new Set(input.extraAgents)] : current.extraAgents,
  };
  const data = { scoringJson: JSON.stringify(next.scoring), commissionRate: next.commissionRate, profileJson: JSON.stringify(next.profile), extraAgentsJson: JSON.stringify(next.extraAgents) };
  await prisma.reaSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
  // New weights or bands change every score.
  if (input.scoring) await rescoreAll(workspaceId);
  return next;
}

/** Who a visit or a follow-up can be given to: workspace members, plus names typed in Settings. */
export async function listAgents(workspaceId: string): Promise<Array<{ userId: string | null; name: string }>> {
  const [members, settings] = await Promise.all([
    prisma.workspaceMember.findMany({ where: { workspaceId, status: "ACTIVE" }, select: { userId: true, user: { select: { displayName: true, firstName: true, email: true } } }, orderBy: { joinedAt: "asc" } }),
    readSettings(workspaceId),
  ]);
  const people = members.map((m) => ({ userId: m.userId as string | null, name: m.user.displayName || m.user.firstName || m.user.email.split("@")[0] }));
  const taken = new Set(people.map((p) => p.name.toLowerCase()));
  return [...people, ...settings.extraAgents.filter((n) => !taken.has(n.toLowerCase())).map((name) => ({ userId: null, name }))];
}

// ---------------------------------------------------------------- listings

export interface ListingView extends ListingFacts {
  notes: string;
  source: string;
}

type ListingRow = { id: string; title: string; propertyType: string; area: string; priceSgd: number; bedrooms: number | null; sizeSqft: number | null; notes: string; source: string; isDemo: boolean };
const listingView = (r: ListingRow): ListingView => ({ id: r.id, title: r.title, propertyType: r.propertyType as PropertyType, area: r.area, priceSgd: r.priceSgd, bedrooms: r.bedrooms, sizeSqft: r.sizeSqft, notes: r.notes, source: r.source, isDemo: r.isDemo });

export async function activeListings(workspaceId: string): Promise<ListingView[]> {
  const rows = await prisma.reaListing.findMany({ where: { workspaceId, active: true }, orderBy: { createdAt: "asc" }, take: MAX_LISTINGS });
  return rows.map(listingView);
}

/** A real lead is only ever matched to real listings. DEMO listings are for DEMO leads. */
export function listingsForLead<T extends { isDemo: boolean }>(lead: { isDemo: boolean }, listings: T[]): T[] {
  return lead.isDemo ? listings : listings.filter((l) => !l.isDemo);
}

export async function createListing(userId: string, workspaceId: string, raw: unknown, source: "MANUAL" | "BRAIN" = "MANUAL"): Promise<ListingView> {
  await requireRea(userId, workspaceId);
  const input = ListingInput.parse(raw);
  if ((await prisma.reaListing.count({ where: { workspaceId, active: true } })) >= MAX_LISTINGS) throw new ReaInputError(`You can keep up to ${MAX_LISTINGS} listings. Remove one first.`);
  const row = await prisma.reaListing.create({ data: { workspaceId, ...input, bedrooms: input.bedrooms ?? null, sizeSqft: input.sizeSqft ?? null, source, createdBy: userId } });
  await rescoreAll(workspaceId);
  return listingView(row);
}

export async function removeListing(userId: string, workspaceId: string, listingId: string): Promise<void> {
  await requireRea(userId, workspaceId);
  const done = await prisma.reaListing.updateMany({ where: { id: listingId, workspaceId, active: true }, data: { active: false } });
  if (done.count === 0) throw new ReaNotFoundError("That listing is no longer here. Press Refresh.");
  await rescoreAll(workspaceId);
}

// ---------------------------------------------------------------- leads

export interface LeadView {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  sources: LeadSource[];
  sourceNote: string;
  language: string;
  budgetSgd: number | null;
  location: string | null;
  propertyType: PropertyType | null;
  timeline: Timeline | null;
  purpose: Purpose | null;
  payment: Payment[];
  consent: string;
  optedOut: boolean;
  doNotContact: boolean;
  needsAnswer: boolean;
  score: number | null;
  band: Band | null;
  breakdown: ScoreResult["breakdown"] | null;
  status: string;
  assignedTo: string | null;
  followUpStartedOn: string | null;
  followUpPaused: boolean;
  isDemo: boolean;
  createdAt: string;
  /** Why no message may be drafted or approved, or null. */
  blocked: string | null;
  needsConsentTick: boolean;
  nextQuestion: QuestionKey | null;
}

export type LeadRow = Awaited<ReturnType<typeof prisma.reaLead.findFirst>> & object;

export function factsOf(row: { budgetSgd: number | null; location: string | null; propertyType: string | null; timeline: string | null; purpose: string | null; paymentJson: string }): LeadFacts {
  return {
    budgetSgd: row.budgetSgd,
    location: row.location,
    propertyType: (row.propertyType as PropertyType | null) || null,
    timeline: (row.timeline as Timeline | null) || null,
    purpose: (row.purpose as Purpose | null) || null,
    payment: parseJson<Payment[]>(row.paymentJson, []).filter((p) => (PAYMENTS as readonly string[]).includes(p)),
  };
}

export function leadView(row: LeadRow): LeadView {
  const facts = factsOf(row);
  const breakdown = parseJson<ScoreResult["breakdown"] | null>(row.breakdownJson, null);
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    sources: parseJson<LeadSource[]>(row.sourcesJson, []).filter((s) => (LEAD_SOURCES as readonly string[]).includes(s)),
    sourceNote: row.sourceNote,
    language: row.language,
    ...facts,
    consent: row.consent,
    optedOut: row.optedOut,
    doNotContact: row.doNotContact,
    needsAnswer: row.needsAnswer,
    score: row.score,
    band: (row.band as Band | null) || null,
    breakdown: breakdown && breakdown.budget ? breakdown : null,
    status: row.status,
    assignedTo: row.assignedTo,
    followUpStartedOn: row.followUpStartedOn,
    followUpPaused: row.followUpPaused,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
    blocked: contactBlock(row),
    needsConsentTick: needsConsentTick(row),
    nextQuestion: nextQuestion(facts),
  };
}

export async function requireLead(workspaceId: string, leadId: string): Promise<LeadRow> {
  const row = await prisma.reaLead.findFirst({ where: { id: leadId, workspaceId } });
  if (!row) throw new ReaNotFoundError("That lead is no longer here. Press Refresh.");
  return row;
}

/** Works out a lead's score from its answers and the agent's listings, and saves it. */
export async function rescoreLead(workspaceId: string, leadId: string, shared?: { listings: ListingView[]; scoring: ScoringRulesValue }): Promise<ScoreResult> {
  const row = await requireLead(workspaceId, leadId);
  const listings = listingsForLead(row, shared?.listings ?? (await activeListings(workspaceId)));
  const scoring = shared?.scoring ?? (await readSettings(workspaceId)).scoring;
  const result = scoreLead(factsOf(row), listings, scoring);
  await prisma.reaLead.update({ where: { id: row.id }, data: { score: result.score, band: result.band, breakdownJson: JSON.stringify(result.breakdown) } });
  return result;
}

export async function rescoreAll(workspaceId: string): Promise<void> {
  const [leads, listings, settings] = await Promise.all([prisma.reaLead.findMany({ where: { workspaceId }, select: { id: true } }), activeListings(workspaceId), readSettings(workspaceId)]);
  for (const lead of leads) await rescoreLead(workspaceId, lead.id, { listings, scoring: settings.scoring });
}

export async function addEvent(workspaceId: string, leadId: string, step: string, text: string, systems: ReaSystemKey[], at?: Date): Promise<void> {
  await prisma.reaEvent.create({ data: { workspaceId, leadId, step, text, systemsJson: JSON.stringify(systems), ...(at ? { createdAt: at } : {}) } });
}

/** A lead with the same phone or email, if there is one. */
export async function findDuplicate(workspaceId: string, phone: string | null, email: string | null, exceptId?: string): Promise<LeadRow | null> {
  const or = [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])];
  if (or.length === 0) return null;
  return prisma.reaLead.findFirst({ where: { workspaceId, OR: or, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, orderBy: { createdAt: "asc" } });
}

const sameContactWhere = (workspaceId: string, phone: string | null, email: string | null) => ({ workspaceId, OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])] });

/** True when any lead with this phone or email may not be contacted. */
export async function sameContactBlocked(workspaceId: string, phone: string | null, email: string | null): Promise<boolean> {
  if (!phone && !email) return false;
  const rows = await prisma.reaLead.findMany({ where: sameContactWhere(workspaceId, phone, email), select: { consent: true, optedOut: true, doNotContact: true } });
  return rows.some((r) => Boolean(contactBlock(r)));
}

export type DuplicateChoice = "ASK" | "ADD_SOURCE" | "ADD_ANYWAY";
export interface CreateLeadResult {
  /** Set when the same phone or email is already in the inbox and the caller has not chosen what to do. */
  duplicate: LeadView | null;
  lead: LeadView | null;
}

/**
 * Adds a lead. Same phone or email as an existing lead: nothing is saved and the existing lead is
 * returned, until the person picks "Add the new source to it" or "Add anyway".
 */
export async function createLead(userId: string, workspaceId: string, raw: unknown, choice: DuplicateChoice = "ASK", opts: { isDemo?: boolean; skipAccess?: boolean } = {}): Promise<CreateLeadResult> {
  if (!opts.skipAccess) await requireRea(userId, workspaceId);
  const input = LeadInput.parse(raw);
  const phone = normalisePhone(input.phone);
  const email = normaliseEmail(input.email);
  if (!phone && !email) throw new ReaInputError("Add a phone number or an email so NEXUS can spot duplicates.");

  const existing = await findDuplicate(workspaceId, phone, email);
  if (existing && choice === "ADD_ANYWAY" && !opts.isDemo && (await sameContactBlocked(workspaceId, phone, email))) {
    throw new ReaBlockedError("A lead with this phone or email is marked opted out, do not contact or no consent. NEXUS will not add it again as a new lead. Open the existing lead instead.");
  }
  if (existing && choice === "ASK") return { duplicate: leadView(existing), lead: null };
  if (existing && choice === "ADD_SOURCE") {
    const sources = [...new Set([...parseJson<string[]>(existing.sourcesJson, []), input.source])];
    const row = await prisma.reaLead.update({ where: { id: existing.id }, data: { sourcesJson: JSON.stringify(sources), phone: existing.phone || phone, email: existing.email || email } });
    await addEvent(workspaceId, row.id, "SOURCE_ADDED", `Also came in from ${SOURCE_LABEL[input.source]}.`, ["marketing", "sales"]);
    return { duplicate: null, lead: leadView(row) };
  }
  if ((await prisma.reaLead.count({ where: { workspaceId } })) >= MAX_LEADS) throw new ReaInputError(`The inbox holds up to ${MAX_LEADS} leads. Export and remove old ones first.`);

  const row = await prisma.reaLead.create({
    data: {
      workspaceId,
      name: input.name,
      phone,
      email,
      sourcesJson: JSON.stringify([input.source]),
      sourceNote: input.sourceNote,
      language: input.language,
      budgetSgd: input.budgetSgd ?? null,
      location: input.location || null,
      propertyType: input.propertyType ?? null,
      timeline: input.timeline ?? null,
      purpose: input.purpose ?? null,
      paymentJson: JSON.stringify(input.payment ?? []),
      consent: input.consent,
      consentConfirmedBy: input.consent === "YES" ? userId : null,
      isDemo: Boolean(opts.isDemo),
      createdBy: userId,
    },
  });
  await addEvent(workspaceId, row.id, "LEAD_ADDED", `Lead added from ${SOURCE_LABEL[input.source]}.`, ["marketing", "sales", "legal"]);
  await rescoreLead(workspaceId, row.id);
  return { duplicate: null, lead: leadView(await requireLead(workspaceId, row.id)) };
}

export async function updateLead(userId: string, workspaceId: string, leadId: string, raw: unknown): Promise<LeadView> {
  await requireRea(userId, workspaceId);
  const patch = LeadPatch.parse(raw);
  const before = await requireLead(workspaceId, leadId);
  const clearsBlock = (before.optedOut && patch.optedOut === false) || (before.doNotContact && patch.doNotContact === false) || (before.consent === "NO" && patch.consent !== undefined && patch.consent !== "NO");
  if (clearsBlock) await requireReaManager(userId, workspaceId).catch(() => {
    throw new ReaManagerOnlyError("Only the owner or an admin can undo Opted out, Do not contact or Consent: No.");
  });
  const { payment, consent, ...rest } = patch;
  const data: Record<string, unknown> = { ...rest };
  if (payment) data.paymentJson = JSON.stringify(payment);
  if (consent) {
    data.consent = consent;
    data.consentConfirmedBy = consent === "YES" ? userId : null;
  }
  await prisma.reaLead.update({ where: { id: before.id }, data });
  const after = await requireLead(workspaceId, leadId);
  // A lead that may no longer be contacted: nothing waiting may go out, and follow-ups stop.
  if (!contactBlock(before) && contactBlock(after)) await stopContact(workspaceId, leadId, userId);
  // A closed or lost lead gets no more follow-ups.
  if (patch.status === "LOST" || patch.status === "CLOSED") await prisma.reaFollowUp.updateMany({ where: { workspaceId, leadId, status: { in: ["DUE", "DRAFTED"] } }, data: { status: "SKIPPED" } });
  if (clearsBlock) {
    const who = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    await addEvent(workspaceId, leadId, "BLOCK_CLEARED", `Contact block removed by ${who?.displayName || "the owner or an admin"}.`, ["legal"]);
  }
  if (consent && consent !== before.consent) await addEvent(workspaceId, leadId, "CONSENT", `Consent set to ${consent === "YES" ? "yes" : consent === "NO" ? "no" : "not recorded"}.`, ["legal"]);
  await rescoreLead(workspaceId, leadId);
  return leadView(await requireLead(workspaceId, leadId));
}

/** Rejects every waiting message and skips every open follow-up for a lead that may not be contacted. */
export async function stopContact(workspaceId: string, leadId: string, userId: string | null, spread = true): Promise<void> {
  await prisma.reaMessage.updateMany({ where: { workspaceId, leadId, status: "PENDING" }, data: { status: "REJECTED", decidedBy: userId, decidedAt: new Date() } });
  await prisma.reaFollowUp.updateMany({ where: { workspaceId, leadId, status: { in: ["DUE", "DRAFTED"] } }, data: { status: "SKIPPED" } });
  await addEvent(workspaceId, leadId, "CONTACT_STOPPED", "Marked not to be contacted. Waiting messages rejected and follow-ups stopped.", ["legal", "operations"]);
  if (!spread) return;
  const lead = await prisma.reaLead.findFirst({ where: { id: leadId, workspaceId }, select: { phone: true, email: true } });
  if (!lead || (!lead.phone && !lead.email)) return;
  const twins = await prisma.reaLead.findMany({ where: { ...sameContactWhere(workspaceId, lead.phone, lead.email), NOT: { id: leadId } }, select: { id: true, consent: true, optedOut: true, doNotContact: true } });
  for (const twin of twins) {
    if (contactBlock(twin)) continue;
    await prisma.reaLead.update({ where: { id: twin.id }, data: { doNotContact: true } });
    await stopContact(workspaceId, twin.id, userId, false);
  }
}

export async function deleteLead(userId: string, workspaceId: string, leadId: string): Promise<void> {
  await requireRea(userId, workspaceId);
  const row = await requireLead(workspaceId, leadId);
  if (!row.isDemo && contactBlock(row)) {
    await requireReaManager(userId, workspaceId).catch(() => {
      throw new ReaManagerOnlyError("This lead is marked not to be contacted. Only the owner or an admin can delete it, because deleting it also removes that record.");
    });
  }
  await prisma.reaLead.delete({ where: { id: row.id } });
}

export async function listLeads(userId: string, workspaceId: string): Promise<LeadView[]> {
  await requireRea(userId, workspaceId);
  const rows = await prisma.reaLead.findMany({ where: { workspaceId }, orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: MAX_LEADS });
  return rows.map(leadView);
}

export interface MessageView {
  id: string;
  leadId: string;
  direction: string;
  kind: string;
  questionKey: string | null;
  text: string;
  textEn: string | null;
  status: string;
  simulated: boolean;
  draftSource: string;
  createdAt: string;
}
type MessageRow = { id: string; leadId: string; direction: string; kind: string; questionKey: string | null; text: string; textEn: string | null; status: string; simulated: boolean; draftSource: string; createdAt: Date };
export const messageView = (m: MessageRow): MessageView => ({ id: m.id, leadId: m.leadId, direction: m.direction, kind: m.kind, questionKey: m.questionKey, text: m.text, textEn: m.textEn, status: m.status, simulated: m.simulated, draftSource: m.draftSource, createdAt: m.createdAt.toISOString() });

export interface VisitView {
  id: string;
  leadId: string;
  leadName: string;
  propertyText: string;
  startsAt: string;
  agentName: string;
  status: string;
  isDemo: boolean;
}
export interface FollowUpView {
  id: string;
  leadId: string;
  leadName: string;
  band: string | null;
  dayOffset: number;
  dueOn: string;
  status: string;
  paused: boolean;
  blocked: string | null;
}
export interface EventView {
  id: string;
  step: string;
  text: string;
  systems: ReaSystemKey[];
  createdAt: string;
}

export interface LeadDetail {
  lead: LeadView;
  messages: MessageView[];
  visits: VisitView[];
  followUps: FollowUpView[];
  events: EventView[];
  matches: ListingMatch[];
}

export async function getLeadDetail(userId: string, workspaceId: string, leadId: string): Promise<LeadDetail> {
  await requireRea(userId, workspaceId);
  const row = await requireLead(workspaceId, leadId);
  const [messages, visits, followUps, events, listings] = await Promise.all([
    prisma.reaMessage.findMany({ where: { workspaceId, leadId }, orderBy: { createdAt: "asc" }, take: 500 }),
    prisma.reaVisit.findMany({ where: { workspaceId, leadId }, orderBy: { startsAt: "asc" } }),
    prisma.reaFollowUp.findMany({ where: { workspaceId, leadId }, orderBy: { dayOffset: "asc" } }),
    prisma.reaEvent.findMany({ where: { workspaceId, leadId }, orderBy: { createdAt: "asc" }, take: 200 }),
    activeListings(workspaceId),
  ]);
  const lead = leadView(row);
  return {
    lead,
    messages: messages.map(messageView),
    visits: visits.map((v) => ({ id: v.id, leadId: v.leadId, leadName: row.name, propertyText: v.propertyText, startsAt: v.startsAt.toISOString(), agentName: v.agentName, status: v.status, isDemo: v.isDemo })),
    followUps: followUps.map((f) => ({ id: f.id, leadId: f.leadId, leadName: row.name, band: row.band, dayOffset: f.dayOffset, dueOn: f.dueOn, status: f.status, paused: row.followUpPaused, blocked: lead.blocked })),
    events: events.map((e) => ({ id: e.id, step: e.step, text: e.text, systems: parseJson<ReaSystemKey[]>(e.systemsJson, []), createdAt: e.createdAt.toISOString() })),
    matches: matchListings(factsOf(row), listingsForLead(row, listings)),
  };
}

// ---------------------------------------------------------------- dashboard

export interface DashboardView {
  canManage: boolean;
  today: string;
  counts: ReaCounts;
  systems: Record<ReaSystemKey, string[]>;
  awaiting: Array<MessageView & { leadName: string; isDemo: boolean; phone: string | null }>;
  dueToday: FollowUpView[];
  visitsThisWeek: VisitView[];
  hasDemo: boolean;
  settings: ReaSettingsView;
}

export async function readCounts(workspaceId: string, now = new Date()): Promise<{ counts: ReaCounts; today: string; weekStart: string }> {
  const today = sgDay(now);
  const weekStart = mondayOf(today);
  const weekFrom = new Date(`${weekStart}T00:00:00+08:00`);
  const weekTo = new Date(`${addDays(weekStart, 7)}T00:00:00+08:00`);
  const [leads, listings, settings, visits, dueRows, awaiting] = await Promise.all([
    prisma.reaLead.findMany({ where: { workspaceId }, select: { id: true, isDemo: true, budgetSgd: true, location: true, propertyType: true, timeline: true, purpose: true, paymentJson: true, band: true, status: true, consent: true, optedOut: true, doNotContact: true, needsAnswer: true, followUpPaused: true, assignedTo: true } }),
    activeListings(workspaceId),
    readSettings(workspaceId),
    prisma.reaVisit.findMany({ where: { workspaceId, status: "BOOKED" }, select: { startsAt: true, agentName: true } }),
    prisma.reaFollowUp.findMany({ where: { workspaceId, status: { in: ["DUE", "DRAFTED"] }, dueOn: { lte: today } }, select: { leadId: true } }),
    prisma.reaMessage.count({ where: { workspaceId, status: "PENDING" } }),
  ]);
  const byId = new Map(leads.map((l) => [l.id, l]));
  // A paused or blocked lead's follow-ups are not "due": nobody should act on them.
  const due = dueRows.filter((f) => {
    const lead = byId.get(f.leadId);
    return lead && !lead.followUpPaused && !contactBlock(lead);
  });
  const agents = new Map<string, { name: string; visits: number; followUps: number }>();
  const bump = (name: string | null, field: "visits" | "followUps") => {
    const key = (name || "Not assigned").trim() || "Not assigned";
    const row = agents.get(key) || { name: key, visits: 0, followUps: 0 };
    row[field] += 1;
    agents.set(key, row);
  };
  const upcoming = visits.filter((v) => v.startsAt >= weekFrom && v.startsAt < weekTo);
  upcoming.forEach((v) => bump(v.agentName, "visits"));
  due.forEach((f) => bump(byId.get(f.leadId)?.assignedTo ?? null, "followUps"));
  const band = (b: string) => leads.filter((l) => l.band === b).length;
  const counts: ReaCounts = {
    leads: leads.length,
    hot: band("HOT"),
    warm: band("WARM"),
    cold: band("COLD"),
    unscored: leads.filter((l) => !l.band).length,
    visitsThisWeek: upcoming.length,
    visitsBooked: visits.length,
    followUpsDue: due.length,
    awaitingApproval: awaiting,
    listings: listings.length,
    leadsWithMatches: leads.filter((l) => matchListings(factsOf(l), listingsForLead(l, listings), 1).length > 0).length,
    commission: commissionEstimate(leads.map((l) => ({ ...l, blocked: contactBlock(l) })), settings.commissionRate),
    commissionRate: settings.commissionRate,
    consentYes: leads.filter((l) => l.consent === "YES").length,
    consentMissing: leads.filter((l) => l.consent === "NOT_RECORDED").length,
    optedOut: leads.filter((l) => l.optedOut).length,
    doNotContact: leads.filter((l) => l.doNotContact).length,
    needsAnswer: leads.filter((l) => l.needsAnswer).length,
    agents: [...agents.values()].sort((a, b) => b.visits + b.followUps - (a.visits + a.followUps)),
  };
  return { counts, today, weekStart };
}

export async function getDashboard(userId: string, workspaceId: string, now = new Date()): Promise<DashboardView> {
  const access = await requireRea(userId, workspaceId);
  const { counts, today, weekStart } = await readCounts(workspaceId, now);
  const weekFrom = new Date(`${weekStart}T00:00:00+08:00`);
  const weekTo = new Date(`${addDays(weekStart, 7)}T00:00:00+08:00`);
  const [awaiting, dueRows, visits, demo, settings] = await Promise.all([
    prisma.reaMessage.findMany({ where: { workspaceId, status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 50, include: { lead: { select: { name: true, isDemo: true, phone: true } } } }),
    prisma.reaFollowUp.findMany({ where: { workspaceId, status: { in: ["DUE", "DRAFTED"] }, dueOn: { lte: today } }, orderBy: { dueOn: "asc" }, take: 100, include: { lead: { select: { name: true, band: true, followUpPaused: true, consent: true, optedOut: true, doNotContact: true } } } }),
    prisma.reaVisit.findMany({ where: { workspaceId, status: "BOOKED", startsAt: { gte: weekFrom, lt: weekTo } }, orderBy: { startsAt: "asc" }, include: { lead: { select: { name: true } } } }),
    prisma.reaLead.count({ where: { workspaceId, isDemo: true } }),
    readSettings(workspaceId),
  ]);
  return {
    canManage: access.canManage,
    today,
    counts,
    systems: systemLines(counts),
    awaiting: awaiting.map((m) => ({ ...messageView(m), leadName: m.lead.name, isDemo: m.lead.isDemo, phone: m.lead.phone })),
    // Same rule as the count: a paused or blocked lead's follow-ups are not "due".
    dueToday: dueRows
      .map((f) => ({ id: f.id, leadId: f.leadId, leadName: f.lead.name, band: f.lead.band, dayOffset: f.dayOffset, dueOn: f.dueOn, status: f.status, paused: f.lead.followUpPaused, blocked: contactBlock(f.lead) }))
      .filter((f) => !f.paused && !f.blocked),
    visitsThisWeek: visits.map((v) => ({ id: v.id, leadId: v.leadId, leadName: v.lead.name, propertyText: v.propertyText, startsAt: v.startsAt.toISOString(), agentName: v.agentName, status: v.status, isDemo: v.isDemo })),
    hasDemo: demo > 0,
    settings,
  };
}

// ---------------------------------------------------------------- export

/**
 * All leads as a spreadsheet file. The phone and email of opted-out and do-not-contact leads are
 * left out unless the person asks for them, so the file cannot be used to message them by mistake.
 */
export async function exportLeadsCsv(userId: string, workspaceId: string, includeBlockedContacts = false): Promise<string> {
  await requireRea(userId, workspaceId);
  if (includeBlockedContacts) await requireReaManager(userId, workspaceId).catch(() => {
    throw new ReaManagerOnlyError("Only the owner or an admin can download the phone and email of leads that must not be messaged.");
  });
  const rows = await prisma.reaLead.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" }, take: MAX_LEADS });
  const header = ["Name", "Phone", "Email", "Source", "Budget (SGD)", "Location", "Property type", "Timeline", "Purpose", "Payment", "Score", "Band", "Status", "Consent", "Opted out", "Do not contact", "Demo", "Added (SGT)"];
  const body = rows.map((r) => {
    const v = leadView(r);
    const hide = Boolean(v.blocked) && !includeBlockedContacts;
    return [
      v.name,
      hide ? "(hidden: not to be contacted)" : v.phone || "",
      hide ? "(hidden: not to be contacted)" : v.email || "",
      v.sources.map((s) => SOURCE_LABEL[s]).join(" + "),
      v.budgetSgd ?? "",
      v.location || "",
      v.propertyType ? PROPERTY_TYPE_LABEL[v.propertyType] : "",
      v.timeline ? TIMELINE_LABEL[v.timeline] : "",
      v.purpose ? PURPOSE_LABEL[v.purpose] : "",
      v.payment.map((p) => PAYMENT_LABEL[p]).join(" + "),
      v.score ?? "",
      v.band || "",
      STATUS_LABEL[v.status as keyof typeof STATUS_LABEL] || v.status,
      v.consent === "YES" ? "Yes" : v.consent === "NO" ? "No" : "Not recorded",
      v.optedOut ? "Yes" : "No",
      v.doNotContact ? "Yes" : "No",
      v.isDemo ? "DEMO" : "",
      sgDay(r.createdAt),
    ];
  });
  return toCsv(header, body);
}
