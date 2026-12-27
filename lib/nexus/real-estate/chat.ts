import { prisma } from "../../prisma";
import { defaultAiDeps, draftMessage, resolveAi, simulateBuyerReply, type ReaAiDeps } from "./ai";
import {
  FOLLOW_UP_TEMPLATE,
  HOLDING_TEMPLATE,
  MAX_MESSAGE,
  QUESTION_KEYS,
  QUESTION_TEMPLATE,
  ReaBlockedError,
  ReaInputError,
  VISIT_TEMPLATE,
  VisitInput,
  WRAP_UP_TEMPLATE,
  answered,
  asksRegulatedQuestion,
  asksToOptOut,
  contactBlock,
  fill,
  followUpDates,
  matchListings,
  nextQuestion,
  parseAnswer,
  sgDay,
  sgInstant,
  sgWhen,
  whatsappLink,
  type Language,
  type LeadFacts,
  type QuestionKey,
  type VisitMessageKind,
} from "./rules";
import {
  ReaNotFoundError,
  activeListings,
  addEvent,
  factsOf,
  listAgents,
  messageView,
  readSettings,
  requireLead,
  requireRea,
  rescoreLead,
  stopContact,
  type FollowUpView,
  type LeadRow,
  type MessageView,
  type VisitView,
  listingsForLead,
} from "./service";

/**
 * The WhatsApp agent (demo mode), follow-ups and site visits. NEXUS never sends a WhatsApp message:
 * every outbound message waits as PENDING until a person approves, edits or rejects it, and an
 * approved message is only marked approved. The person presses send in WhatsApp themselves.
 * A lead that is opted out, do-not-contact or without consent gets no draft and no approval.
 */

const VISIT_CLASH_MINUTES = 60;

/** Stops with the reason when this lead may not be messaged. `consentTick` records consent first. */
async function ensureContactable(userId: string, workspaceId: string, lead: LeadRow, consentTick: boolean): Promise<LeadRow> {
  const blocked = contactBlock(lead);
  if (blocked) throw new ReaBlockedError(blocked);
  if (lead.consent === "YES") return lead;
  if (!consentTick) throw new ReaBlockedError('Consent is not on record for this lead. Tick "I have this buyer\'s consent to message them" first.');
  const row = await prisma.reaLead.update({ where: { id: lead.id }, data: { consent: "YES", consentConfirmedBy: userId } });
  await addEvent(workspaceId, lead.id, "CONSENT", "Consent confirmed by the agent.", ["legal"]);
  return row;
}

async function draftContext(workspaceId: string, lead: LeadRow) {
  const [settings, listings, history] = await Promise.all([
    readSettings(workspaceId),
    activeListings(workspaceId),
    prisma.reaMessage.findMany({ where: { workspaceId, leadId: lead.id, status: { in: ["APPROVED", "RECEIVED"] } }, orderBy: { createdAt: "asc" }, take: 40, select: { direction: true, text: true, textEn: true } }),
  ]);
  return {
    settings,
    matched: matchListings(factsOf(lead), listingsForLead(lead, listings)).map((m) => m.listing),
    history: history.map((m) => ({ direction: m.direction, text: m.textEn || m.text })),
  };
}

interface NewOutbound {
  kind: string;
  questionKey?: string | null;
  base: string;
  visitId?: string | null;
  followUpId?: string | null;
}

async function createOutbound(userId: string, workspaceId: string, lead: LeadRow, out: NewOutbound, deps: ReaAiDeps): Promise<MessageView> {
  const ctx = await draftContext(workspaceId, lead);
  const runtime = await resolveAi(workspaceId, userId, deps);
  const draft = await draftMessage(runtime, { base: out.base, language: lead.language as Language, leadName: lead.name, profile: ctx.settings.profile, listings: ctx.matched, history: ctx.history });
  const row = await prisma.reaMessage.create({
    data: {
      workspaceId,
      leadId: lead.id,
      direction: "OUT",
      kind: out.kind,
      questionKey: out.questionKey ?? null,
      text: draft.text,
      textEn: draft.textEn,
      status: "PENDING",
      draftSource: draft.source,
      visitId: out.visitId ?? null,
      followUpId: out.followUpId ?? null,
      createdBy: userId,
    },
  });
  return messageView(row);
}

const names = (lead: LeadRow, agentName: string) => ({ name: lead.name.split(/\s+/)[0] || lead.name, agent: agentName || "your agent" });

/**
 * Drafts the next message of the 6 questions, in order. One at a time: a message already waiting
 * for approval is returned as it is. When all 6 are answered, drafts the thank-you once.
 */
export async function draftNextMessage(userId: string, workspaceId: string, leadId: string, opts: { consentTick?: boolean; holding?: boolean } = {}, deps: ReaAiDeps = defaultAiDeps()): Promise<MessageView | null> {
  await requireRea(userId, workspaceId);
  const lead = await ensureContactable(userId, workspaceId, await requireLead(workspaceId, leadId), Boolean(opts.consentTick));
  const waiting = await prisma.reaMessage.findFirst({ where: { workspaceId, leadId, status: "PENDING", kind: { in: ["QUESTION", "REPLY"] } }, orderBy: { createdAt: "asc" } });
  if (waiting) return messageView(waiting);
  const settings = await readSettings(workspaceId);
  const values = names(lead, settings.profile.agentName);
  if (opts.holding) return createOutbound(userId, workspaceId, lead, { kind: "REPLY", questionKey: "holding", base: fill(HOLDING_TEMPLATE, values) }, deps);
  const key = nextQuestion(factsOf(lead));
  if (key) return createOutbound(userId, workspaceId, lead, { kind: "QUESTION", questionKey: key, base: fill(QUESTION_TEMPLATE[key], values) }, deps);
  const wrapped = await prisma.reaMessage.findFirst({ where: { workspaceId, leadId, kind: "REPLY", questionKey: "wrap", status: { not: "REJECTED" } } });
  if (wrapped) return null;
  return createOutbound(userId, workspaceId, lead, { kind: "REPLY", questionKey: "wrap", base: fill(WRAP_UP_TEMPLATE, values) }, deps);
}

export interface BuyerSaysResult {
  recorded: MessageView;
  /** What NEXUS read from the reply. */
  understood: string[];
  optedOut: boolean;
  needsAnswer: boolean;
  /** The next message, waiting for approval, when one could be drafted. */
  next: MessageView | null;
}

/**
 * Records what the buyer said (typed, pasted or simulated), reads the answer to the question that
 * was asked, re-scores the lead, pauses its follow-ups and drafts the next message.
 */
export async function buyerSays(userId: string, workspaceId: string, leadId: string, rawText: string, opts: { simulated?: boolean } = {}, deps: ReaAiDeps = defaultAiDeps()): Promise<BuyerSaysResult> {
  await requireRea(userId, workspaceId);
  const text = String(rawText || "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim();
  if (!text) throw new ReaInputError("Type or paste what the buyer said.");
  if (text.length > MAX_MESSAGE) throw new ReaInputError(`Keep the buyer's message under ${MAX_MESSAGE} characters.`);
  let lead = await requireLead(workspaceId, leadId);
  const recorded = messageView(await prisma.reaMessage.create({ data: { workspaceId, leadId, direction: "IN", kind: "BUYER", text, status: "RECEIVED", simulated: Boolean(opts.simulated), draftSource: "USER", createdBy: userId } }));

  if (asksToOptOut(text)) {
    await prisma.reaLead.update({ where: { id: lead.id }, data: { optedOut: true } });
    await stopContact(workspaceId, leadId, userId);
    return { recorded, understood: ["The buyer asked for no more messages. Marked as opted out."], optedOut: true, needsAnswer: false, next: null };
  }

  const facts = factsOf(lead);
  const current = nextQuestion(facts);
  const change: Partial<LeadFacts> = {};
  // A question about a rule ("How much CPF can I use?") is not an answer: nothing is read from it.
  const regulated = asksRegulatedQuestion(text);
  if (current && !regulated) Object.assign(change, parseAnswer(current, text));
  // A buyer often answers more than one question in a reply. Location is free text, so it is only
  // read when it is the question that was asked.
  if (!regulated) for (const key of QUESTION_KEYS) if (key !== current && key !== "location" && !answered(facts, key)) Object.assign(change, parseAnswer(key, text));

  const understood: string[] = [];
  const data: Record<string, unknown> = {};
  if (change.budgetSgd) {
    data.budgetSgd = change.budgetSgd;
    understood.push("budget");
  }
  if (change.location) {
    data.location = change.location;
    understood.push("location");
  }
  if (change.propertyType) {
    data.propertyType = change.propertyType;
    understood.push("property type");
  }
  if (change.timeline) {
    data.timeline = change.timeline;
    understood.push("timeline");
  }
  if (change.purpose) {
    data.purpose = change.purpose;
    understood.push("purpose");
  }
  if (change.payment?.length) {
    data.paymentJson = JSON.stringify(change.payment);
    understood.push("payment");
  }

  if (regulated) data.needsAnswer = true;
  const wasFollowing = Boolean(lead.followUpStartedOn) && !lead.followUpPaused;
  if (wasFollowing) data.followUpPaused = true;
  const done = nextQuestion({ ...facts, ...change, payment: change.payment ?? facts.payment }) === null;
  if (lead.status === "NEW" || lead.status === "QUALIFYING") data.status = done ? "QUALIFIED" : "QUALIFYING";
  lead = await prisma.reaLead.update({ where: { id: lead.id }, data });

  if (wasFollowing) await addEvent(workspaceId, leadId, "FOLLOW_UP_PAUSED", "Buyer replied. Follow-ups paused.", ["operations", "marketing"]);
  if (regulated) await addEvent(workspaceId, leadId, "NEEDS_ANSWER", "The buyer asked something NEXUS does not answer. Flagged: Needs your answer.", ["sales", "legal"]);
  if (understood.length) {
    const score = await rescoreLead(workspaceId, leadId);
    if (done && !answeredAll(facts)) {
      await addEvent(workspaceId, leadId, "QUALIFIED", "All 6 questions answered.", ["marketing", "sales"]);
      await addEvent(workspaceId, leadId, "SCORED", `Scored ${score.score}: ${score.band}.`, ["sales", "finance"]);
      const matches = matchListings(factsOf(lead), listingsForLead(lead, await activeListings(workspaceId)));
      if (matches.length) await addEvent(workspaceId, leadId, "MATCHED", `Matched to ${matches.length} of your listings.`, ["product", "sales"]);
    }
  }

  // A question still waiting for approval that the buyer has now answered is dropped, not asked again.
  const after = factsOf(await requireLead(workspaceId, leadId));
  const stale = await prisma.reaMessage.findMany({ where: { workspaceId, leadId, status: "PENDING", kind: "QUESTION" }, select: { id: true, questionKey: true } });
  for (const m of stale) {
    if (m.questionKey && QUESTION_KEYS.includes(m.questionKey as QuestionKey) && answered(after, m.questionKey as QuestionKey)) {
      await prisma.reaMessage.update({ where: { id: m.id }, data: { status: "REJECTED", decidedBy: userId, decidedAt: new Date() } });
    }
  }

  let next: MessageView | null = null;
  lead = await requireLead(workspaceId, leadId);
  if (!contactBlock(lead) && lead.consent === "YES") next = await draftNextMessage(userId, workspaceId, leadId, { holding: regulated }, deps);
  return { recorded, understood: understood.length ? [`Read from the reply: ${understood.join(", ")}.`] : current ? ['Saved, but NEXUS could not read an answer from it. Type the answer again in plain words, for example "budget 1.2m" or "condo".'] : [], optedOut: false, needsAnswer: regulated, next };
}

const answeredAll = (facts: LeadFacts) => nextQuestion(facts) === null;

/** "Simulate buyer reply": an invented answer to the last approved question, labelled SIMULATED. */
export async function simulateBuyer(userId: string, workspaceId: string, leadId: string, deps: ReaAiDeps = defaultAiDeps()): Promise<BuyerSaysResult> {
  await requireRea(userId, workspaceId);
  const lead = await requireLead(workspaceId, leadId);
  // A made-up answer would change a real buyer's details and score, so this is for DEMO leads only.
  if (!lead.isDemo) throw new ReaInputError("Simulate works on DEMO leads only. For a real buyer, paste what they said.");
  const key = nextQuestion(factsOf(lead));
  if (!key) throw new ReaInputError("All 6 questions are answered. There is nothing to simulate.");
  const asked = await prisma.reaMessage.findFirst({ where: { workspaceId, leadId, kind: "QUESTION", questionKey: key, status: "APPROVED" }, orderBy: { createdAt: "desc" } });
  if (!asked) throw new ReaInputError("Approve the agent's question first, then simulate the buyer's reply.");
  const runtime = await resolveAi(workspaceId, userId, deps);
  const reply = await simulateBuyerReply(runtime, asked.textEn || asked.text, key as QuestionKey);
  return buyerSays(userId, workspaceId, leadId, reply, { simulated: true }, deps);
}

export interface DecideResult {
  message: MessageView;
  /** "Open in WhatsApp": set only for an approved message to a lead with a phone number. */
  whatsappUrl: string | null;
}

/**
 * Approve, edit or reject a waiting message. Edit keeps it waiting with the new text. Approve only
 * marks it "Approved (demo, not sent by NEXUS)"; the first approval starts the follow-up schedule.
 */
export async function decideMessage(userId: string, workspaceId: string, messageId: string, input: { decision: "APPROVE" | "EDIT" | "REJECT"; text?: string }, now = new Date()): Promise<DecideResult> {
  await requireRea(userId, workspaceId);
  const message = await prisma.reaMessage.findFirst({ where: { id: messageId, workspaceId } });
  if (!message) throw new ReaNotFoundError("That message is no longer here. Press Refresh.");
  if (message.status !== "PENDING") throw new ReaInputError("That message was already decided. Press Refresh.");
  const lead = await requireLead(workspaceId, message.leadId);

  if (input.decision === "REJECT") {
    const row = await prisma.reaMessage.update({ where: { id: message.id }, data: { status: "REJECTED", decidedBy: userId, decidedAt: now } });
    if (message.followUpId) await prisma.reaFollowUp.updateMany({ where: { id: message.followUpId, workspaceId, status: "DRAFTED" }, data: { status: "DUE", messageId: null } });
    return { message: messageView(row), whatsappUrl: null };
  }
  if (input.decision === "EDIT") {
    const text = String(input.text || "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim();
    if (!text) throw new ReaInputError("The message cannot be empty.");
    if (text.length > MAX_MESSAGE) throw new ReaInputError(`Keep the message under ${MAX_MESSAGE} characters.`);
    // The English version no longer matches an edited message, so it is dropped.
    const row = await prisma.reaMessage.update({ where: { id: message.id }, data: { text, textEn: null, draftSource: "USER" } });
    return { message: messageView(row), whatsappUrl: null };
  }

  const blocked = contactBlock(lead);
  if (blocked) throw new ReaBlockedError(blocked);
  if (lead.consent !== "YES") throw new ReaBlockedError('Consent is not on record for this lead. Under "This lead", set Consent to be contacted to Yes, then approve.');
  if (message.followUpId && lead.followUpPaused) throw new ReaBlockedError("Follow-ups are paused because the buyer replied. Press Resume first, or reject this follow-up.");
  const row = await prisma.reaMessage.update({ where: { id: message.id }, data: { status: "APPROVED", decidedBy: userId, decidedAt: now } });
  if (message.followUpId) await prisma.reaFollowUp.updateMany({ where: { id: message.followUpId, workspaceId }, data: { status: "DONE" } });
  if (!lead.followUpStartedOn) await startFollowUps(workspaceId, lead, now);
  if (lead.status === "NEW") await prisma.reaLead.update({ where: { id: lead.id }, data: { status: "QUALIFYING" } });
  return { message: messageView(row), whatsappUrl: whatsappLink(lead.phone, row.text) };
}

/** Day 0 is today (this approved message). Days 1, 3, 7 and 14 become due on their dates. */
async function startFollowUps(workspaceId: string, lead: LeadRow, now: Date): Promise<void> {
  const start = sgDay(now);
  await prisma.reaLead.update({ where: { id: lead.id }, data: { followUpStartedOn: start, followUpPaused: false } });
  for (const step of followUpDates(start)) {
    await prisma.reaFollowUp.upsert({
      where: { leadId_dayOffset: { leadId: lead.id, dayOffset: step.dayOffset } },
      create: { workspaceId, leadId: lead.id, dayOffset: step.dayOffset, dueOn: step.dueOn, status: step.dayOffset === 0 ? "DONE" : "DUE" },
      update: {},
    });
  }
  await addEvent(workspaceId, lead.id, "FOLLOW_UP_STARTED", "First message approved. Follow-ups set for day 1, 3, 7 and 14.", ["operations", "marketing"]);
}

// ---------------------------------------------------------------- follow-ups

export async function listFollowUps(userId: string, workspaceId: string): Promise<FollowUpView[]> {
  await requireRea(userId, workspaceId);
  const rows = await prisma.reaFollowUp.findMany({
    where: { workspaceId, status: { in: ["DUE", "DRAFTED"] } },
    orderBy: [{ dueOn: "asc" }, { dayOffset: "asc" }],
    take: 500,
    include: { lead: { select: { name: true, band: true, followUpPaused: true, consent: true, optedOut: true, doNotContact: true } } },
  });
  return rows.map((f) => ({ id: f.id, leadId: f.leadId, leadName: f.lead.name, band: f.lead.band, dayOffset: f.dayOffset, dueOn: f.dueOn, status: f.status, paused: f.lead.followUpPaused, blocked: contactBlock(f.lead) }));
}

/** Drafts a due follow-up into the approval list. Not for a paused or blocked lead, and not early. */
export async function draftFollowUp(userId: string, workspaceId: string, followUpId: string, now = new Date(), deps: ReaAiDeps = defaultAiDeps()): Promise<MessageView> {
  await requireRea(userId, workspaceId);
  const step = await prisma.reaFollowUp.findFirst({ where: { id: followUpId, workspaceId } });
  if (!step) throw new ReaNotFoundError("That follow-up is no longer here. Press Refresh.");
  if (step.status !== "DUE") throw new ReaInputError("That follow-up is already drafted or done. Press Refresh.");
  if (step.dueOn > sgDay(now)) throw new ReaInputError("That follow-up is not due yet.");
  const lead = await ensureContactable(userId, workspaceId, await requireLead(workspaceId, step.leadId), false);
  if (lead.followUpPaused) throw new ReaBlockedError("Follow-ups are paused because the buyer replied. Press Resume to continue them.");
  if (lead.status === "LOST" || lead.status === "CLOSED") throw new ReaInputError("This lead is closed or lost, so it gets no more follow-ups.");
  if (await prisma.reaFollowUp.findFirst({ where: { workspaceId, leadId: lead.id, status: "DRAFTED" } })) throw new ReaInputError("A follow-up for this lead is already waiting for your approval. Approve or reject it first.");
  // Catching up after a pause: one message, not one for every missed day.
  await prisma.reaFollowUp.updateMany({ where: { workspaceId, leadId: lead.id, status: "DUE", dueOn: { lte: sgDay(now) }, NOT: { id: step.id } }, data: { status: "SKIPPED" } });
  const settings = await readSettings(workspaceId);
  const base = fill(FOLLOW_UP_TEMPLATE[step.dayOffset] || FOLLOW_UP_TEMPLATE[7], names(lead, settings.profile.agentName));
  const message = await createOutbound(userId, workspaceId, lead, { kind: "FOLLOW_UP", base, followUpId: step.id }, deps);
  await prisma.reaFollowUp.update({ where: { id: step.id }, data: { status: "DRAFTED", messageId: message.id } });
  return message;
}

export async function setFollowUpsPaused(userId: string, workspaceId: string, leadId: string, paused: boolean): Promise<void> {
  await requireRea(userId, workspaceId);
  const lead = await requireLead(workspaceId, leadId);
  if (!lead.followUpStartedOn) throw new ReaInputError("Follow-ups start after the first approved message.");
  await prisma.reaLead.update({ where: { id: lead.id }, data: { followUpPaused: paused } });
  await addEvent(workspaceId, leadId, paused ? "FOLLOW_UP_PAUSED" : "FOLLOW_UP_RESUMED", paused ? "Follow-ups paused." : "Follow-ups resumed.", ["operations"]);
}

// ---------------------------------------------------------------- site visits

type VisitRow = { id: string; leadId: string; propertyText: string; startsAt: Date; agentName: string; status: string; isDemo: boolean };
const visitView = (v: VisitRow, leadName: string): VisitView => ({ id: v.id, leadId: v.leadId, leadName, propertyText: v.propertyText, startsAt: v.startsAt.toISOString(), agentName: v.agentName, status: v.status, isDemo: v.isDemo });

export interface BookVisitResult {
  /** The same agent already has a visit within an hour. Nothing was saved; book again with confirmClash. */
  clash: VisitView | null;
  visit: VisitView | null;
  /** Confirmation, reminder and feedback messages waiting for approval. Empty when the lead may not be messaged. */
  messages: MessageView[];
  note: string | null;
}

/**
 * Books a site visit for a HOT or WARM lead and drafts its confirmation, reminder and feedback
 * messages for approval. Kept in NEXUS only: nothing is added to any calendar.
 */
export async function bookVisit(userId: string, workspaceId: string, raw: unknown, opts: { confirmClash?: boolean; now?: Date } = {}, deps: ReaAiDeps = defaultAiDeps()): Promise<BookVisitResult> {
  await requireRea(userId, workspaceId);
  const input = VisitInput.parse(raw);
  const now = opts.now || new Date();
  const lead = await requireLead(workspaceId, input.leadId);
  if (lead.band !== "HOT" && lead.band !== "WARM") throw new ReaInputError("Site visits are booked for HOT and WARM leads. Finish qualifying this lead first.");
  const startsAt = sgInstant(input.day, input.time);
  if (startsAt.getTime() < now.getTime()) throw new ReaInputError("Pick a date and time in the future (Singapore time).");

  let propertyText = input.propertyText;
  if (input.listingId) {
    const listing = await prisma.reaListing.findFirst({ where: { id: input.listingId, workspaceId, active: true } });
    if (!listing) throw new ReaInputError("That listing is no longer here. Pick another.");
    if (listing.isDemo && !lead.isDemo) throw new ReaInputError("That is a DEMO listing. Pick one of your own listings, or type the property.");
    propertyText = `${listing.title}, ${listing.area}`;
  }
  if (!propertyText) throw new ReaInputError("Pick a listing or type the property.");

  const agents = await listAgents(workspaceId);
  const agent = input.agentUserId ? agents.find((a) => a.userId === input.agentUserId) : agents.find((a) => a.name.toLowerCase() === input.agentName.toLowerCase());
  if (!agent) throw new ReaInputError("Pick an agent from the list. Add other names in Settings.");

  if (!opts.confirmClash) {
    const span = VISIT_CLASH_MINUTES * 60 * 1000;
    const clash = await prisma.reaVisit.findFirst({
      where: { workspaceId, status: "BOOKED", OR: [{ agentName: agent.name }, { leadId: lead.id }], startsAt: { gt: new Date(startsAt.getTime() - span), lt: new Date(startsAt.getTime() + span) } },
      include: { lead: { select: { name: true } } },
    });
    if (clash) return { clash: visitView(clash, clash.lead.name), visit: null, messages: [], note: null };
  }

  const visit = await prisma.reaVisit.create({ data: { workspaceId, leadId: lead.id, listingId: input.listingId || null, propertyText, startsAt, agentUserId: agent.userId, agentName: agent.name, createdBy: userId } });
  await prisma.reaLead.update({ where: { id: lead.id }, data: { status: "VISIT_BOOKED", assignedTo: lead.assignedTo || agent.name } });
  await addEvent(workspaceId, lead.id, "VISIT_BOOKED", `Site visit booked: ${propertyText}, ${sgWhen(startsAt)}, with ${agent.name}.`, ["operations", "sales", "hr"]);

  const messages: MessageView[] = [];
  let note: string | null = null;
  const blocked = contactBlock(lead);
  if (blocked) note = "Visit booked. No messages were drafted: this lead is not to be contacted.";
  else if (lead.consent !== "YES") note = "Visit booked. No messages were drafted: consent is not on record for this lead.";
  else {
    const values = { ...names(lead, agent.name), property: propertyText, when: sgWhen(startsAt) };
    for (const kind of Object.keys(VISIT_TEMPLATE) as VisitMessageKind[]) messages.push(await createOutbound(userId, workspaceId, lead, { kind, base: fill(VISIT_TEMPLATE[kind], values), visitId: visit.id }, deps));
  }
  return { clash: null, visit: visitView(visit, lead.name), messages, note };
}

export async function setVisitStatus(userId: string, workspaceId: string, visitId: string, status: "DONE" | "CANCELLED"): Promise<void> {
  await requireRea(userId, workspaceId);
  const visit = await prisma.reaVisit.findFirst({ where: { id: visitId, workspaceId } });
  if (!visit) throw new ReaNotFoundError("That visit is no longer here. Press Refresh.");
  if (visit.status !== "BOOKED") throw new ReaInputError("That visit is already closed.");
  await prisma.reaVisit.update({ where: { id: visit.id }, data: { status } });
  if (status === "CANCELLED") {
    // A cancelled visit's waiting messages must not go out.
    await prisma.reaMessage.updateMany({ where: { workspaceId, visitId: visit.id, status: "PENDING" }, data: { status: "REJECTED", decidedBy: userId, decidedAt: new Date() } });
    const others = await prisma.reaVisit.count({ where: { workspaceId, leadId: visit.leadId, status: "BOOKED" } });
    if (others === 0) await prisma.reaLead.updateMany({ where: { id: visit.leadId, workspaceId, status: "VISIT_BOOKED" }, data: { status: "QUALIFIED" } });
  }
  await addEvent(workspaceId, visit.leadId, status === "DONE" ? "VISIT_DONE" : "VISIT_CANCELLED", status === "DONE" ? "Site visit marked done." : "Site visit cancelled.", ["operations", "sales"]);
}

/** Visits between two Singapore days (inclusive start, exclusive end), for the calendar. */
export async function listVisits(userId: string, workspaceId: string, fromDay: string, toDay: string): Promise<VisitView[]> {
  await requireRea(userId, workspaceId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDay) || !/^\d{4}-\d{2}-\d{2}$/.test(toDay)) throw new ReaInputError("Pick a valid date range.");
  const rows = await prisma.reaVisit.findMany({
    where: { workspaceId, status: { not: "CANCELLED" }, startsAt: { gte: new Date(`${fromDay}T00:00:00+08:00`), lt: new Date(`${toDay}T00:00:00+08:00`) } },
    orderBy: { startsAt: "asc" },
    take: 500,
    include: { lead: { select: { name: true } } },
  });
  return rows.map((v) => visitView(v, v.lead.name));
}
