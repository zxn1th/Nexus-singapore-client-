import { prisma } from "../../prisma";
import { FOLLOW_UP_DAYS, QUESTION_KEYS, QUESTION_TEMPLATE, ReaInputError, VISIT_TEMPLATE, WRAP_UP_TEMPLATE, addDays, fill, sgDay, sgInstant, sgWhen, type QuestionKey, type ReaSystemKey } from "./rules";
import { addEvent, listAgents, requireReaManager, rescoreAll } from "./service";

/**
 * DEMO data: 6 sample listings and 5 sample Singapore leads, added only when the owner or an admin
 * presses "Load demo leads". Every row is marked isDemo and shows a DEMO label on screen.
 * All people, prices and messages here are made up. Demo leads have no phone number on purpose, so
 * "Open in WhatsApp" can never message a real person's number; their emails use example.com.
 * Scores are not written here: they are worked out by the same rules as real leads.
 */

const DEMO_LISTINGS = [
  { title: "DEMO Tampines 3-bed condo", propertyType: "CONDO", area: "Tampines", priceSgd: 1_150_000, bedrooms: 3, sizeSqft: 1050 },
  { title: "DEMO Tampines 3-bed condo, high floor", propertyType: "CONDO", area: "Tampines", priceSgd: 1_280_000, bedrooms: 3, sizeSqft: 1130 },
  { title: "DEMO Punggol 4-room HDB", propertyType: "HDB", area: "Punggol", priceSgd: 620_000, bedrooms: 3, sizeSqft: 990 },
  { title: "DEMO Bishan 3-bed condo", propertyType: "CONDO", area: "Bishan", priceSgd: 1_850_000, bedrooms: 3, sizeSqft: 1200 },
  { title: "DEMO Sengkang EC", propertyType: "EC", area: "Sengkang", priceSgd: 1_050_000, bedrooms: 3, sizeSqft: 1010 },
  { title: "DEMO Serangoon terrace house", propertyType: "LANDED", area: "Serangoon", priceSgd: 3_400_000, bedrooms: 4, sizeSqft: 2100 },
] as const;

interface DemoLead {
  name: string;
  email: string;
  source: string;
  budgetSgd: number | null;
  location: string | null;
  propertyType: string | null;
  timeline: string | null;
  purpose: string | null;
  payment: string[];
  consent: string;
  doNotContact?: boolean;
  status: string;
  /** Days ago the lead came in. */
  age: number;
}

const DEMO_LEADS: DemoLead[] = [
  { name: "Priya Nair", email: "priya.demo@example.com", source: "WHATSAPP", budgetSgd: 1_200_000, location: "Tampines", propertyType: "CONDO", timeline: "M3", purpose: "OWN_STAY", payment: ["CPF", "LOAN"], consent: "YES", status: "VISIT_BOOKED", age: 3 },
  { name: "Marcus Lim", email: "marcus.demo@example.com", source: "FACEBOOK", budgetSgd: 650_000, location: "Punggol", propertyType: "HDB", timeline: "M6", purpose: "OWN_STAY", payment: ["LOAN"], consent: "YES", status: "QUALIFIED", age: 3 },
  { name: "Aisha Rahman", email: "aisha.demo@example.com", source: "WEBSITE", budgetSgd: 1_000_000, location: "Sengkang", propertyType: "EC", timeline: "M3", purpose: "OWN_STAY", payment: ["CPF"], consent: "YES", status: "QUALIFIED", age: 2 },
  { name: "Daniel Tan", email: "daniel.demo@example.com", source: "GMAIL", budgetSgd: 2_000_000, location: "Bishan", propertyType: "CONDO", timeline: null, purpose: null, payment: [], consent: "YES", status: "QUALIFYING", age: 1 },
  { name: "Wei Ling Koh", email: "weiling.demo@example.com", source: "FACEBOOK", budgetSgd: 400_000, location: null, propertyType: "HDB", timeline: null, purpose: null, payment: [], consent: "NO", doNotContact: true, status: "NEW", age: 1 },
];

/** What DEMO Priya said to each of the 6 questions. */
const PRIYA_ANSWERS: Record<QuestionKey, string> = {
  budget: "Hi, my budget is about S$1.2m.",
  location: "Tampines",
  propertyType: "A condo.",
  timeline: "We hope to buy within 3 months.",
  purpose: "For our own stay.",
  payment: "CPF and a bank loan.",
};

const minutes = (base: Date, n: number) => new Date(base.getTime() + n * 60 * 1000);

async function seedFollowUps(workspaceId: string, leadId: string, startDay: string, today: string, paused: boolean): Promise<void> {
  await prisma.reaLead.update({ where: { id: leadId }, data: { followUpStartedOn: startDay, followUpPaused: paused } });
  for (const dayOffset of FOLLOW_UP_DAYS) {
    const dueOn = addDays(startDay, dayOffset);
    // Days before today are shown as done; today's and later ones are still due.
    await prisma.reaFollowUp.create({ data: { workspaceId, leadId, dayOffset, dueOn, status: dueOn < today ? "DONE" : "DUE" } });
  }
}

export async function loadDemo(userId: string, workspaceId: string, now = new Date()): Promise<{ leads: number; listings: number }> {
  await requireReaManager(userId, workspaceId);
  if ((await prisma.reaLead.count({ where: { workspaceId, isDemo: true } })) > 0 || (await prisma.reaListing.count({ where: { workspaceId, isDemo: true } })) > 0) {
    throw new ReaInputError("The demo leads are already loaded. Remove them first to load them again.");
  }
  const today = sgDay(now);
  const agentName = (await listAgents(workspaceId))[0]?.name || "Your agent";

  const listings = [];
  for (const l of DEMO_LISTINGS) listings.push(await prisma.reaListing.create({ data: { workspaceId, ...l, notes: "DEMO listing. Not a real property.", source: "DEMO", isDemo: true, createdBy: userId } }));

  const ids: Record<string, string> = {};
  for (const d of DEMO_LEADS) {
    const createdAt = new Date(now.getTime() - d.age * 24 * 3600 * 1000);
    const row = await prisma.reaLead.create({
      data: {
        workspaceId,
        name: d.name,
        email: d.email,
        sourcesJson: JSON.stringify([d.source]),
        sourceNote: "DEMO lead. Not a real person.",
        budgetSgd: d.budgetSgd,
        location: d.location,
        propertyType: d.propertyType,
        timeline: d.timeline,
        purpose: d.purpose,
        paymentJson: JSON.stringify(d.payment),
        consent: d.consent,
        doNotContact: Boolean(d.doNotContact),
        status: d.status,
        assignedTo: agentName,
        isDemo: true,
        createdBy: userId,
        createdAt,
      },
    });
    ids[d.name] = row.id;
  }

  // ---- Priya: the finished end-to-end story.
  const priya = ids["Priya Nair"];
  const start = new Date(now.getTime() - 3 * 24 * 3600 * 1000);
  const step = (text: string, stepKey: string, systems: ReaSystemKey[], at: Date) => addEvent(workspaceId, priya, stepKey, text, systems, at);
  await step("Lead added from WhatsApp. Consent recorded.", "LEAD_ADDED", ["marketing", "sales", "legal"], start);
  let at = minutes(start, 2);
  for (const key of QUESTION_KEYS) {
    await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "OUT", kind: "QUESTION", questionKey: key, text: fill(QUESTION_TEMPLATE[key], { name: "Priya" }), status: "APPROVED", draftSource: "TEMPLATE", decidedBy: userId, decidedAt: at, createdBy: userId, createdAt: at } });
    at = minutes(at, 3);
    await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "IN", kind: "BUYER", text: PRIYA_ANSWERS[key], status: "RECEIVED", simulated: true, draftSource: "USER", createdBy: userId, createdAt: at } });
    at = minutes(at, 2);
  }
  await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "OUT", kind: "REPLY", questionKey: "wrap", text: fill(WRAP_UP_TEMPLATE, { name: "Priya" }), status: "APPROVED", draftSource: "TEMPLATE", decidedBy: userId, decidedAt: at, createdBy: userId, createdAt: at } });
  await step("First message approved. Follow-ups set for day 1, 3, 7 and 14.", "FOLLOW_UP_STARTED", ["operations", "marketing"], minutes(start, 2));
  await step("All 6 questions answered in the WhatsApp chat.", "QUALIFIED", ["marketing", "sales"], at);
  await step("Buyer scored by the example rules: budget match, readiness and payment.", "SCORED", ["sales", "finance"], minutes(at, 1));
  await step("Matched to your Tampines condo listings.", "MATCHED", ["product", "sales"], minutes(at, 2));

  const visitAt = sgInstant(addDays(today, 2), "14:00");
  const tampines = listings[0];
  const propertyText = `${tampines.title}, ${tampines.area}`;
  const visit = await prisma.reaVisit.create({ data: { workspaceId, leadId: priya, listingId: tampines.id, propertyText, startsAt: visitAt, agentName, isDemo: true, createdBy: userId, createdAt: minutes(at, 10) } });
  const visitValues = { name: "Priya", agent: agentName, property: propertyText, when: sgWhen(visitAt) };
  await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "OUT", kind: "VISIT_CONFIRM", text: fill(VISIT_TEMPLATE.VISIT_CONFIRM, visitValues), status: "APPROVED", draftSource: "TEMPLATE", visitId: visit.id, decidedBy: userId, decidedAt: minutes(at, 12), createdBy: userId, createdAt: minutes(at, 11) } });
  await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "OUT", kind: "VISIT_REMINDER", text: fill(VISIT_TEMPLATE.VISIT_REMINDER, visitValues), status: "PENDING", draftSource: "TEMPLATE", visitId: visit.id, createdBy: userId, createdAt: minutes(at, 11) } });
  await prisma.reaMessage.create({ data: { workspaceId, leadId: priya, direction: "OUT", kind: "VISIT_FEEDBACK", text: fill(VISIT_TEMPLATE.VISIT_FEEDBACK, visitValues), status: "PENDING", draftSource: "TEMPLATE", visitId: visit.id, createdBy: userId, createdAt: minutes(at, 11) } });
  await step(`Site visit booked: ${propertyText}, ${sgWhen(visitAt)}, with ${agentName}.`, "VISIT_BOOKED", ["operations", "sales", "hr"], minutes(at, 10));
  await step("Follow-ups resumed by the agent.", "FOLLOW_UP_RESUMED", ["operations"], minutes(at, 13));
  await seedFollowUps(workspaceId, priya, sgDay(start), today, false);

  // ---- Marcus: a follow-up is due today. Aisha: paused because she replied. Daniel: a question is waiting.
  await seedFollowUps(workspaceId, ids["Marcus Lim"], addDays(today, -3), today, false);
  await seedFollowUps(workspaceId, ids["Aisha Rahman"], addDays(today, -1), today, true);
  await addEvent(workspaceId, ids["Aisha Rahman"], "FOLLOW_UP_PAUSED", "Buyer replied. Follow-ups paused.", ["operations", "marketing"]);
  await prisma.reaMessage.create({ data: { workspaceId, leadId: ids["Daniel Tan"], direction: "OUT", kind: "QUESTION", questionKey: "timeline", text: fill(QUESTION_TEMPLATE.timeline, { name: "Daniel" }), status: "PENDING", draftSource: "TEMPLATE", createdBy: userId } });

  await rescoreAll(workspaceId);
  return { leads: DEMO_LEADS.length, listings: DEMO_LISTINGS.length };
}

/** Deletes every DEMO lead (with its chat, visits, follow-ups and timeline) and every DEMO listing. Real rows are never touched. */
export async function removeDemo(userId: string, workspaceId: string): Promise<{ leads: number; listings: number }> {
  await requireReaManager(userId, workspaceId);
  const leads = await prisma.reaLead.deleteMany({ where: { workspaceId, isDemo: true } });
  const listings = await prisma.reaListing.deleteMany({ where: { workspaceId, isDemo: true } });
  await rescoreAll(workspaceId);
  return { leads: leads.count, listings: listings.count };
}
