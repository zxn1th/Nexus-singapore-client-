// Checks Real Estate Automator (Property Agent Pack): the pack gate and roles, the duplicate check,
// scoring and bands, listing matching, the 6 questions in order, the PDPA hard block, approve / edit /
// reject, the follow-up days and the pause on a buyer reply, site visits, DEMO data, the CSV export,
// the AI wording checks and the commission estimate.
// Throwaway database, fake AI, no network. All people, prices and messages are SYNTHETIC.
// Run: npm run test:real-estate
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-real-estate-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.NEXUS_AI_SETTINGS_PATH = path.join(TMP, "no-settings.json");
// Importing the specialist also loads the app's provider registry. Keep this
// fixture offline even if a local model or external account is available.
const realFetch = globalThis.fetch;
let attempts = 0;
globalThis.fetch = async () => {
  attempts++;
  throw new Error("Provider HTTP disabled during the isolated real estate suite.");
};
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const rules = await import("../lib/nexus/real-estate/rules.ts");
const service = await import("../lib/nexus/real-estate/service.ts");
const chat = await import("../lib/nexus/real-estate/chat.ts");
const ai = await import("../lib/nexus/real-estate/ai.ts");
const demo = await import("../lib/nexus/real-estate/demo.ts");
const gmail = await import("../lib/nexus/real-estate/gmail.ts");
const brain = await import("../lib/nexus/real-estate/brain.ts");
const workflows = await import("../lib/nexus/real-estate/workflows.ts");
const { setPackEnabled } = await import("../lib/nexus/packs/packs.ts");

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const rejects = async (p, status, why) => {
  let err;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  assert.ok(err, `${why}: must fail`);
  // A Zod validation error has no status of its own: the API layer answers it with 400.
  assert.equal(err.status ?? err.statusCode ?? (err.name === "ZodError" ? 400 : undefined), status, `${why}: status ${status}, got "${err.message}"`);
  return err;
};

// Monday 7 Dec 2026, 10:00 Singapore.
const NOW = new Date("2026-12-07T02:00:00Z");
const trialEndsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
const mkUser = (id, displayName) => prisma.user.create({ data: { id, firebaseUid: `fb_${id}`, email: `${id}@nexus.test`, displayName, accessStatus: "ACTIVE", trialStartedAt: new Date(), trialEndsAt } });
const owner = await mkUser("rea_owner", "Owner Agent");
const member = await mkUser("rea_member", "Member Agent");
const outsider = await mkUser("rea_outsider", "Outsider");
const ws = await prisma.workspace.create({ data: { name: "Synthetic Realty", slug: "synthetic-realty", type: "BUSINESS", ownerId: owner.id } });
const offWs = await prisma.workspace.create({ data: { name: "Pack Off", slug: "pack-off", type: "BUSINESS", ownerId: owner.id } });
await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: owner.id, role: "OWNER" } });
await prisma.workspaceMember.create({ data: { workspaceId: ws.id, userId: member.id, role: "MEMBER" } });
await prisma.workspaceMember.create({ data: { workspaceId: offWs.id, userId: owner.id, role: "OWNER" } });
await setPackEnabled(ws.id, owner.id, "property_agent", true);

// No AI: every draft uses the built-in wording.
const NO_AI = { resolveProvider: async () => ({ providerType: "DETERMINISTIC", adapter: { generate: async () => ({ text: "" }) }, config: {} }) };
// The connector's approved book-visit action drafts three messages through
// defaultAiDeps rather than the direct chat functions' injected dependencies.
const { connectionService } = await import("../lib/ai/connection.service.ts");
const defaultProvider = connectionService.resolveActiveProvider;
connectionService.resolveActiveProvider = NO_AI.resolveProvider;
const fakeAi = (reply) => ({ resolveProvider: async () => ({ providerType: "ANTHROPIC", adapter: { generate: async () => ({ text: typeof reply === "function" ? reply() : reply }) }, config: {} }) });

const lead = (over = {}) => ({ name: "Synthetic Buyer", phone: "9123 4567", email: "", source: "FACEBOOK", consent: "YES", ...over });

// ---------------------------------------------------------------- pure rules

await check("phone numbers are compared in +65 form", () => {
  assert.equal(rules.normalisePhone("9123 4567"), "+6591234567");
  assert.equal(rules.normalisePhone("+65 9123-4567"), "+6591234567");
  assert.equal(rules.normalisePhone("6591234567"), "+6591234567");
  assert.equal(rules.normalisePhone("+60123456789"), "+60123456789");
  assert.equal(rules.normalisePhone(""), null);
  assert.throws(() => rules.normalisePhone("12345"), /Singapore number/);
  assert.throws(() => rules.normaliseEmail("not-an-email"), /email/);
  assert.equal(rules.normaliseEmail(" Buyer@Example.COM "), "buyer@example.com");
});

await check("WhatsApp link needs a phone and encodes the text", () => {
  assert.equal(rules.whatsappLink(null, "hi"), null);
  assert.equal(rules.whatsappLink("+6591234567", "Hi & bye?"), "https://wa.me/6591234567?text=Hi%20%26%20bye%3F");
});

await check("Singapore dates and times", () => {
  assert.equal(rules.sgDay(new Date("2026-12-06T17:00:00Z")), "2026-12-07");
  assert.equal(rules.sgInstant("2026-12-12", "14:00").toISOString(), "2026-12-12T06:00:00.000Z");
  assert.throws(() => rules.sgInstant("2026-02-31", "14:00"), /not valid/);
  assert.throws(() => rules.sgInstant("2026-12-12", "25:00"), /not valid/);
  assert.match(rules.sgWhen(new Date("2026-12-12T06:00:00Z")), /12 Dec 2026.*2:00\s?pm SGT/i);
  assert.equal(rules.mondayOf("2026-12-10"), "2026-12-07");
  assert.equal(rules.sgd(1200000), "S$1,200,000");
});

const LISTINGS = [
  { id: "l1", title: "T condo", propertyType: "CONDO", area: "Tampines", priceSgd: 1_150_000, bedrooms: 3, sizeSqft: 1000, isDemo: false },
  { id: "l2", title: "T condo high", propertyType: "CONDO", area: "Tampines", priceSgd: 1_280_000, bedrooms: 3, sizeSqft: 1100, isDemo: false },
  { id: "l3", title: "P HDB", propertyType: "HDB", area: "Punggol", priceSgd: 620_000, bedrooms: 3, sizeSqft: 990, isDemo: false },
];
const PRIYA = { budgetSgd: 1_200_000, location: "Tampines", propertyType: "CONDO", timeline: "M3", purpose: "OWN_STAY", payment: ["CPF", "LOAN"] };

await check("Priya (S$1.2m, Tampines, Condo, 3 months, own stay, CPF + loan) scores HOT", () => {
  const r = rules.scoreLead(PRIYA, LISTINGS);
  assert.equal(r.breakdown.budget.points, 40);
  assert.equal(r.breakdown.readiness.points, 31);
  assert.equal(r.breakdown.payment.points, 20);
  assert.equal(r.score, 91);
  assert.equal(r.band, "HOT");
  assert.equal(r.breakdown.budget.max + r.breakdown.readiness.max + r.breakdown.payment.max, 100);
});

await check("bands: HOT 80+, WARM 50-79, COLD under 50", () => {
  assert.equal(rules.bandFor(80, rules.DEFAULT_SCORING), "HOT");
  assert.equal(rules.bandFor(79, rules.DEFAULT_SCORING), "WARM");
  assert.equal(rules.bandFor(50, rules.DEFAULT_SCORING), "WARM");
  assert.equal(rules.bandFor(49, rules.DEFAULT_SCORING), "COLD");
  const empty = rules.scoreLead({ budgetSgd: null, location: null, propertyType: null, timeline: null, purpose: null, payment: [] }, LISTINGS);
  assert.equal(empty.score, 0);
  assert.equal(empty.band, "COLD");
});

await check("scoring rules must add up to 100 and keep WARM under HOT", () => {
  assert.ok(rules.ScoringRules.safeParse({ budget: 30, readiness: 50, payment: 20, hot: 75, warm: 40 }).success);
  assert.equal(rules.ScoringRules.safeParse({ budget: 40, readiness: 40, payment: 40, hot: 80, warm: 50 }).success, false);
  assert.equal(rules.ScoringRules.safeParse({ budget: 40, readiness: 35, payment: 25, hot: 50, warm: 60 }).success, false);
});

await check("matching uses only the agent's listings and never one far over budget", () => {
  const m = rules.matchListings(PRIYA, LISTINGS);
  assert.deepEqual(m.map((x) => x.listing.id), ["l1", "l2"]);
  assert.match(m[0].why, /within budget/);
  assert.match(m[1].why, /10% over/);
  assert.deepEqual(rules.matchListings({ ...PRIYA, budgetSgd: 900_000 }, LISTINGS), []);
  assert.deepEqual(rules.matchListings({ budgetSgd: null, location: null, propertyType: null, timeline: null, purpose: null, payment: [] }, LISTINGS), []);
});

await check("the 6 questions come in a fixed order", () => {
  const facts = { budgetSgd: null, location: null, propertyType: null, timeline: null, purpose: null, payment: [] };
  const order = [];
  const answers = { budget: { budgetSgd: 1 }, location: { location: "x" }, propertyType: { propertyType: "HDB" }, timeline: { timeline: "NOW" }, purpose: { purpose: "OWN_STAY" }, payment: { payment: ["CASH"] } };
  let f = facts;
  for (let i = 0; i < 6; i++) {
    const k = rules.nextQuestion(f);
    order.push(k);
    f = { ...f, ...answers[k] };
  }
  assert.deepEqual(order, ["budget", "location", "propertyType", "timeline", "purpose", "payment"]);
  assert.equal(rules.nextQuestion(f), null);
});

await check("buyer answers are read by rules", () => {
  assert.equal(rules.parseBudget("around 1.2m"), 1_200_000);
  assert.equal(rules.parseBudget("S$1,200,000"), 1_200_000);
  assert.equal(rules.parseBudget("800k"), 800_000);
  assert.equal(rules.parseBudget("within 3 months"), null);
  assert.equal(rules.parsePropertyType("an executive condo"), "EC");
  assert.equal(rules.parsePropertyType("A condo."), "CONDO");
  assert.equal(rules.parsePropertyType("4-room resale flat"), "HDB");
  assert.equal(rules.parseTimeline("We hope to buy within 3 months."), "M3");
  assert.equal(rules.parseTimeline("asap"), "NOW");
  assert.equal(rules.parsePurpose("For our own stay."), "OWN_STAY");
  assert.equal(rules.parsePurpose("for rental yield"), "INVESTMENT");
  assert.deepEqual(rules.parsePayment("CPF and a bank loan."), ["CPF", "LOAN"]);
  assert.deepEqual(rules.parseAnswer("location", "looking at Tampines."), { location: "Tampines" });
});

await check("rule questions and opt-outs are spotted", () => {
  assert.equal(rules.asksRegulatedQuestion("How much CPF can I use?"), true);
  assert.equal(rules.asksRegulatedQuestion("Am I eligible for a grant?"), true);
  assert.equal(rules.asksRegulatedQuestion("CPF and a bank loan."), false);
  assert.equal(rules.asksToOptOut("Please stop messaging me"), true);
  assert.equal(rules.asksToOptOut("not interested"), true);
  assert.equal(rules.asksToOptOut("Tampines"), false);
});

await check("PDPA: opted out, do not contact and consent 'no' block; missing consent needs a tick", () => {
  assert.match(rules.contactBlock({ consent: "YES", optedOut: true, doNotContact: false }), /opted out/);
  assert.match(rules.contactBlock({ consent: "YES", optedOut: false, doNotContact: true }), /Do not contact/);
  assert.match(rules.contactBlock({ consent: "NO", optedOut: false, doNotContact: false }), /consent/);
  assert.equal(rules.contactBlock({ consent: "NOT_RECORDED", optedOut: false, doNotContact: false }), null);
  assert.equal(rules.needsConsentTick({ consent: "NOT_RECORDED", optedOut: false, doNotContact: false }), true);
  assert.equal(rules.needsConsentTick({ consent: "YES", optedOut: false, doNotContact: false }), false);
});

await check("follow-ups fall on day 0, 1, 3, 7 and 14", () => {
  assert.deepEqual(rules.followUpDates("2026-12-07").map((f) => f.dueOn), ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-14", "2026-12-21"]);
});

await check("commission is blank until a rate is set, then counts HOT and WARM only", () => {
  const leads = [
    { budgetSgd: 1_000_000, band: "HOT", status: "QUALIFIED" },
    { budgetSgd: 500_000, band: "WARM", status: "NEW" },
    { budgetSgd: 900_000, band: "COLD", status: "NEW" },
    { budgetSgd: 2_000_000, band: "HOT", status: "LOST" },
  ];
  assert.equal(rules.commissionEstimate(leads, null), null);
  assert.equal(rules.commissionEstimate(leads, 2), 30_000);
});

await check("CSV export escapes commas, quotes and formulas", () => {
  const csv = rules.toCsv(["Name", "Note"], [["Tan, A", 'said "hi"'], ["=SUM(A1)", "+65"]]);
  assert.equal(csv, 'Name,Note\r\n"Tan, A","said ""hi"""\r\n\'=SUM(A1),\'+65\r\n');
});

await check("an AI draft is refused when it adds a price, a rule, a promise, a percentage or a link", () => {
  const base = rules.QUESTION_TEMPLATE.budget;
  assert.equal(ai.draftProblem("Hi Priya, may I know your budget in SGD?", base, []), null);
  assert.match(ai.draftProblem("We have one at S$1,150,000 for you. Budget?", base, []), /price/);
  assert.equal(ai.draftProblem("We have one at S$1,150,000 for you. Budget?", base, LISTINGS), null);
  assert.match(ai.draftProblem("Something around 1.1m would suit. Budget?", base, LISTINGS), /price/);
  assert.match(ai.draftProblem("ABSD applies to you. Budget?", base, []), /rule/);
  assert.match(ai.draftProblem("I guarantee you will love it. Budget?", base, []), /promise/);
  assert.match(ai.draftProblem("You can take 75% of it. Budget?", base, []), /percentage/);
  // Found in review: rules, prices and promises written in words, and in other languages.
  for (const bad of ["You can use your CPF Ordinary Account for the downpayment. Budget?", "The bank will lend you three quarters of the price. Budget?", "It is about $2,100 psf. Budget?", "I can do ten percent off. Budget?", "It is about one point two million. Budget?", "See bit.ly/x. Budget?", "这个单位保证升值。预算？", "Harga dijamin naik. Bajet?"]) {
    assert.ok(ai.draftProblem(bad, base, []), `refused: ${bad}`);
  }
  assert.match(ai.draftProblem("See https://example.com. Budget?", base, []), /link/);
  // The payment question itself names CPF and a loan: that is allowed.
  assert.equal(ai.draftProblem("How will you pay: cash, CPF, a loan, or a mix?", rules.QUESTION_TEMPLATE.payment, []), null);
});

// ---------------------------------------------------------------- access

await check("the pack must be on, and only members get in", async () => {
  await rejects(service.listLeads(owner.id, offWs.id), 409, "pack off");
  await rejects(service.listLeads(outsider.id, ws.id), 403, "not a member");
  assert.deepEqual(await service.listLeads(member.id, ws.id), []);
});

await check("only the owner or an admin changes settings and loads demo data", async () => {
  await rejects(service.saveSettings(member.id, ws.id, { commissionRate: 1 }), 403, "member saves settings");
  await rejects(demo.loadDemo(member.id, ws.id, NOW), 403, "member loads demo");
  const s = await service.saveSettings(owner.id, ws.id, { profile: { agentName: "Owner Agent", agency: "Synthetic Realty", areas: "Tampines", tone: "warm" }, extraAgents: ["Typed Agent"] });
  assert.equal(s.commissionRate, null);
  assert.deepEqual(s.scoring, rules.DEFAULT_SCORING);
  const agents = await service.listAgents(ws.id);
  assert.deepEqual(agents.map((a) => a.name), ["Owner Agent", "Member Agent", "Typed Agent"]);
  assert.equal(agents[2].userId, null);
});

// ---------------------------------------------------------------- listings and leads

let condo;
await check("a member adds listings; prices are whole SGD from the user", async () => {
  condo = await service.createListing(member.id, ws.id, { title: "T condo", propertyType: "CONDO", area: "Tampines", priceSgd: 1_150_000, bedrooms: 3 });
  await service.createListing(owner.id, ws.id, { title: "P HDB", propertyType: "HDB", area: "Punggol", priceSgd: 620_000 });
  await rejects(service.createListing(owner.id, ws.id, { title: "No price", propertyType: "HDB", area: "Punggol", priceSgd: 0 }), 400, "no price");
  assert.equal((await service.activeListings(ws.id)).length, 2);
});

let buyer;
await check("a lead needs a phone or an email, and starts scored", async () => {
  await rejects(service.createLead(member.id, ws.id, lead({ phone: "" })), 400, "no contact");
  const r = await service.createLead(member.id, ws.id, lead());
  buyer = r.lead;
  assert.equal(r.duplicate, null);
  assert.equal(buyer.phone, "+6591234567");
  assert.deepEqual(buyer.sources, ["FACEBOOK"]);
  assert.equal(buyer.score, 0);
  assert.equal(buyer.band, "COLD");
  assert.equal(buyer.nextQuestion, "budget");
});

await check("duplicate phone or email: stop and ask, then add the source or add anyway", async () => {
  const again = await service.createLead(owner.id, ws.id, lead({ name: "Same Person", phone: "+65 9123 4567", source: "WHATSAPP" }));
  assert.equal(again.lead, null);
  assert.equal(again.duplicate.id, buyer.id);
  assert.equal(await prisma.reaLead.count({ where: { workspaceId: ws.id } }), 1);
  const merged = await service.createLead(owner.id, ws.id, lead({ name: "Same Person", phone: "91234567", source: "WHATSAPP" }), "ADD_SOURCE");
  assert.equal(merged.lead.id, buyer.id);
  assert.deepEqual(merged.lead.sources, ["FACEBOOK", "WHATSAPP"]);
  assert.equal(await prisma.reaLead.count({ where: { workspaceId: ws.id } }), 1);
  const byEmail = await service.createLead(owner.id, ws.id, lead({ name: "Email One", phone: "", email: "a@nexus.test" }));
  const dupEmail = await service.createLead(owner.id, ws.id, lead({ name: "Email Two", phone: "", email: "A@NEXUS.test" }));
  assert.equal(dupEmail.duplicate.id, byEmail.lead.id);
  const anyway = await service.createLead(owner.id, ws.id, lead({ name: "Email Two", phone: "", email: "A@NEXUS.test" }), "ADD_ANYWAY");
  assert.ok(anyway.lead.id !== byEmail.lead.id);
  await service.deleteLead(owner.id, ws.id, anyway.lead.id);
  await service.deleteLead(owner.id, ws.id, byEmail.lead.id);
});

// ---------------------------------------------------------------- the WhatsApp agent

let q1;
await check("the first question is drafted and waits for approval", async () => {
  q1 = await chat.draftNextMessage(member.id, ws.id, buyer.id, {}, NO_AI);
  assert.equal(q1.status, "PENDING");
  assert.equal(q1.kind, "QUESTION");
  assert.equal(q1.questionKey, "budget");
  assert.equal(q1.draftSource, "TEMPLATE");
  assert.match(q1.text, /^Hi Synthetic, .*budget in SGD\?$/);
  // One at a time: asking again returns the same waiting message.
  assert.equal((await chat.draftNextMessage(member.id, ws.id, buyer.id, {}, NO_AI)).id, q1.id);
  assert.equal(await prisma.reaFollowUp.count({ where: { leadId: buyer.id } }), 0);
});

await check("edit keeps it waiting; approve marks it approved and starts follow-ups", async () => {
  await rejects(chat.decideMessage(member.id, ws.id, q1.id, { decision: "EDIT", text: "  " }), 400, "empty edit");
  const edited = await chat.decideMessage(member.id, ws.id, q1.id, { decision: "EDIT", text: "Hi, may I know your budget in SGD?" });
  assert.equal(edited.message.status, "PENDING");
  assert.equal(edited.message.draftSource, "USER");
  assert.equal(edited.whatsappUrl, null);
  const done = await chat.decideMessage(member.id, ws.id, q1.id, { decision: "APPROVE" }, NOW);
  assert.equal(done.message.status, "APPROVED");
  assert.ok(done.whatsappUrl.startsWith("https://wa.me/6591234567?text=Hi%2C%20may"));
  await rejects(chat.decideMessage(member.id, ws.id, q1.id, { decision: "REJECT" }), 400, "decide twice");
  const steps = await prisma.reaFollowUp.findMany({ where: { leadId: buyer.id }, orderBy: { dayOffset: "asc" } });
  assert.deepEqual(steps.map((s) => [s.dayOffset, s.dueOn, s.status]), [[0, "2026-12-07", "DONE"], [1, "2026-12-08", "DUE"], [3, "2026-12-10", "DUE"], [7, "2026-12-14", "DUE"], [14, "2026-12-21", "DUE"]]);
  const row = await prisma.reaLead.findUnique({ where: { id: buyer.id } });
  assert.equal(row.followUpStartedOn, "2026-12-07");
  assert.equal(row.status, "QUALIFYING");
});

await check("a buyer reply is read, pauses follow-ups and drafts the next question", async () => {
  const r = await chat.buyerSays(member.id, ws.id, buyer.id, "Around 1.2m, for a condo", {}, NO_AI);
  assert.equal(r.recorded.direction, "IN");
  assert.equal(r.recorded.simulated, false);
  assert.match(r.understood[0], /budget, property type/);
  assert.equal(r.next.questionKey, "location");
  const row = await prisma.reaLead.findUnique({ where: { id: buyer.id } });
  assert.equal(row.budgetSgd, 1_200_000);
  assert.equal(row.propertyType, "CONDO");
  assert.equal(row.followUpPaused, true);
  await rejects(chat.buyerSays(member.id, ws.id, buyer.id, "   ", {}, NO_AI), 400, "empty reply");
  await rejects(chat.buyerSays(member.id, ws.id, buyer.id, "x".repeat(1001), {}, NO_AI), 400, "long reply");
});

await check("simulate is for DEMO leads only, needs an approved question, and the reply is labelled SIMULATED", async () => {
  // A real lead: refused, and nothing about the buyer changes.
  const before = await prisma.reaLead.findUnique({ where: { id: buyer.id } });
  const err = await rejects(chat.simulateBuyer(member.id, ws.id, buyer.id, NO_AI), 400, "simulate on a real lead");
  assert.match(err.message, /DEMO leads only/);
  const unchanged = await prisma.reaLead.findUnique({ where: { id: buyer.id } });
  assert.deepEqual([unchanged.location, unchanged.score, unchanged.status], [before.location, before.score, before.status]);
  // The same lead marked DEMO for this check only, then put back.
  await prisma.reaLead.update({ where: { id: buyer.id }, data: { isDemo: true } });
  await rejects(chat.simulateBuyer(member.id, ws.id, buyer.id, NO_AI), 400, "question not approved yet");
  const pending = await prisma.reaMessage.findFirst({ where: { leadId: buyer.id, status: "PENDING" } });
  await chat.decideMessage(member.id, ws.id, pending.id, { decision: "APPROVE" }, NOW);
  const r = await chat.simulateBuyer(member.id, ws.id, buyer.id, NO_AI);
  assert.equal(r.recorded.simulated, true);
  assert.equal(r.recorded.text, "Tampines");
  // Property type was already answered, so the next question skips to the timeline.
  assert.equal(r.next.questionKey, "timeline");
  await prisma.reaLead.update({ where: { id: buyer.id }, data: { isDemo: false } });
});

await check("a rule question flags the lead and drafts only a holding line", async () => {
  const pending = await prisma.reaMessage.findFirst({ where: { leadId: buyer.id, status: "PENDING" } });
  await chat.decideMessage(member.id, ws.id, pending.id, { decision: "REJECT" });
  const r = await chat.buyerSays(member.id, ws.id, buyer.id, "How much CPF can I use for this?", {}, NO_AI);
  assert.equal(r.needsAnswer, true);
  assert.equal(r.next.kind, "REPLY");
  assert.equal(r.next.questionKey, "holding");
  assert.match(r.next.text, /I will answer that personally/);
  assert.doesNotMatch(r.next.text, /\d|%/);
  assert.equal((await prisma.reaLead.findUnique({ where: { id: buyer.id } })).needsAnswer, true);
  await chat.decideMessage(member.id, ws.id, r.next.id, { decision: "REJECT" });
});

await check("answering the rest qualifies and scores the lead", async () => {
  for (const [key, reply] of [["timeline", "within 3 months"], ["purpose", "own stay"], ["payment", "CPF and loan"]]) {
    const q = await chat.draftNextMessage(member.id, ws.id, buyer.id, {}, NO_AI);
    assert.equal(q.questionKey, key);
    await chat.decideMessage(member.id, ws.id, q.id, { decision: "APPROVE" }, NOW);
    await chat.buyerSays(member.id, ws.id, buyer.id, reply, {}, NO_AI);
  }
  const d = await service.getLeadDetail(member.id, ws.id, buyer.id);
  assert.equal(d.lead.nextQuestion, null);
  assert.equal(d.lead.status, "QUALIFIED");
  assert.equal(d.lead.score, 91);
  assert.equal(d.lead.band, "HOT");
  assert.deepEqual(d.matches.map((m) => m.listing.id), [condo.id]);
  const steps = d.events.map((e) => e.step);
  for (const s of ["LEAD_ADDED", "FOLLOW_UP_STARTED", "FOLLOW_UP_PAUSED", "NEEDS_ANSWER", "QUALIFIED", "SCORED", "MATCHED"]) assert.ok(steps.includes(s), `timeline has ${s}`);
  // The thank-you is drafted once.
  const wrap = d.messages.filter((m) => m.questionKey === "wrap");
  assert.equal(wrap.length, 1);
  await chat.decideMessage(member.id, ws.id, wrap[0].id, { decision: "APPROVE" }, NOW);
  assert.equal(await chat.draftNextMessage(member.id, ws.id, buyer.id, {}, NO_AI), null);
});

await check("the AI rewords in the lead's language with an English version; a bad draft falls back", async () => {
  const r = await service.createLead(owner.id, ws.id, lead({ name: "Mei Synthetic", phone: "8123 4567", language: "ZH" }));
  const good = await chat.draftNextMessage(owner.id, ws.id, r.lead.id, {}, fakeAi(JSON.stringify({ text: "你好，请问您的预算是多少新元？", english: "Hello, may I know your budget in SGD?" })));
  assert.equal(good.draftSource, "AI");
  assert.equal(good.textEn, "Hello, may I know your budget in SGD?");
  await chat.decideMessage(owner.id, ws.id, good.id, { decision: "REJECT" });
  const bad = await chat.draftNextMessage(owner.id, ws.id, r.lead.id, {}, fakeAi(JSON.stringify({ text: "预算？", english: "Prices will rise 10% so buy now. Budget?" })));
  assert.equal(bad.draftSource, "TEMPLATE");
  assert.match(bad.text, /budget in SGD/);
  await chat.decideMessage(owner.id, ws.id, bad.id, { decision: "REJECT" });
  const broken = await chat.draftNextMessage(owner.id, ws.id, r.lead.id, {}, fakeAi("not json"));
  assert.equal(broken.draftSource, "TEMPLATE");
  await service.deleteLead(owner.id, ws.id, r.lead.id);
});

// ---------------------------------------------------------------- PDPA hard block

await check("no consent on record: a tick is needed; consent 'no', opt-out and do-not-contact block everything", async () => {
  const r = await service.createLead(owner.id, ws.id, lead({ name: "No Consent", phone: "8990 0001", consent: "NOT_RECORDED" }));
  const err = await rejects(chat.draftNextMessage(owner.id, ws.id, r.lead.id, {}, NO_AI), 409, "no consent");
  assert.match(err.message, /I have this buyer's consent/);
  const q = await chat.draftNextMessage(owner.id, ws.id, r.lead.id, { consentTick: true }, NO_AI);
  assert.equal(q.status, "PENDING");
  assert.equal((await prisma.reaLead.findUnique({ where: { id: r.lead.id } })).consentConfirmedBy, owner.id);

  // Marking do-not-contact rejects what is waiting and stops follow-ups.
  await chat.decideMessage(owner.id, ws.id, q.id, { decision: "APPROVE" }, NOW);
  const q2 = (await chat.buyerSays(owner.id, ws.id, r.lead.id, "900k", {}, NO_AI)).next;
  assert.equal(q2.status, "PENDING");
  const flagged = await service.updateLead(owner.id, ws.id, r.lead.id, { doNotContact: true });
  assert.match(flagged.blocked, /Do not contact/);
  assert.equal((await prisma.reaMessage.findUnique({ where: { id: q2.id } })).status, "REJECTED");
  assert.equal(await prisma.reaFollowUp.count({ where: { leadId: r.lead.id, status: "DUE" } }), 0);
  await rejects(chat.draftNextMessage(owner.id, ws.id, r.lead.id, { consentTick: true }, NO_AI), 409, "do not contact: draft");
  // Even a message that slips into the queue cannot be approved.
  const slipped = await prisma.reaMessage.create({ data: { workspaceId: ws.id, leadId: r.lead.id, direction: "OUT", kind: "QUESTION", text: "x", status: "PENDING" } });
  await rejects(chat.decideMessage(owner.id, ws.id, slipped.id, { decision: "APPROVE" }), 409, "do not contact: approve");

  const r2 = await service.createLead(owner.id, ws.id, lead({ name: "Opt Out", phone: "8333 4444" }));
  const first = await chat.draftNextMessage(owner.id, ws.id, r2.lead.id, {}, NO_AI);
  await chat.decideMessage(owner.id, ws.id, first.id, { decision: "APPROVE" }, NOW);
  const said = await chat.buyerSays(owner.id, ws.id, r2.lead.id, "Please stop messaging me", {}, NO_AI);
  assert.equal(said.optedOut, true);
  assert.equal(said.next, null);
  assert.equal((await prisma.reaLead.findUnique({ where: { id: r2.lead.id } })).optedOut, true);
  await rejects(chat.draftNextMessage(owner.id, ws.id, r2.lead.id, {}, NO_AI), 409, "opted out");

  const r3 = await service.createLead(owner.id, ws.id, lead({ name: "Said No", phone: "8444 5555", consent: "NO" }));
  await rejects(chat.draftNextMessage(owner.id, ws.id, r3.lead.id, { consentTick: true }, NO_AI), 409, "consent no");
});

// ---------------------------------------------------------------- follow-ups

await check("a follow-up is drafted only when due, not while paused, and Resume continues it", async () => {
  const steps = await prisma.reaFollowUp.findMany({ where: { leadId: buyer.id }, orderBy: { dayOffset: "asc" } });
  const day1 = steps[1];
  await rejects(chat.draftFollowUp(member.id, ws.id, day1.id, NOW, NO_AI), 400, "not due yet");
  const TUE = new Date("2026-12-08T02:00:00Z");
  await rejects(chat.draftFollowUp(member.id, ws.id, day1.id, TUE, NO_AI), 409, "paused");
  assert.equal((await service.readCounts(ws.id, TUE)).counts.followUpsDue, 0);
  await chat.setFollowUpsPaused(member.id, ws.id, buyer.id, false);
  assert.equal((await service.readCounts(ws.id, TUE)).counts.followUpsDue, 1);
  const msg = await chat.draftFollowUp(member.id, ws.id, day1.id, TUE, NO_AI);
  assert.equal(msg.kind, "FOLLOW_UP");
  assert.equal(msg.status, "PENDING");
  await rejects(chat.draftFollowUp(member.id, ws.id, day1.id, TUE, NO_AI), 400, "drafted twice");
  // Rejecting the draft puts the follow-up back as due; approving marks it done.
  await chat.decideMessage(member.id, ws.id, msg.id, { decision: "REJECT" });
  assert.equal((await prisma.reaFollowUp.findUnique({ where: { id: day1.id } })).status, "DUE");
  const again = await chat.draftFollowUp(member.id, ws.id, day1.id, TUE, NO_AI);
  await chat.decideMessage(member.id, ws.id, again.id, { decision: "APPROVE" }, TUE);
  assert.equal((await prisma.reaFollowUp.findUnique({ where: { id: day1.id } })).status, "DONE");
});

// ---------------------------------------------------------------- site visits

let visit;
await check("a visit is booked for a HOT or WARM lead with three messages to approve", async () => {
  const cold = await service.createLead(owner.id, ws.id, lead({ name: "Cold Lead", phone: "8555 6666" }));
  await rejects(chat.bookVisit(member.id, ws.id, { leadId: cold.lead.id, propertyText: "Somewhere", day: "2026-12-12", time: "14:00", agentName: "Owner Agent" }, { now: NOW }, NO_AI), 400, "cold lead");
  await rejects(chat.bookVisit(member.id, ws.id, { leadId: buyer.id, listingId: condo.id, day: "2026-12-01", time: "14:00", agentName: "Owner Agent" }, { now: NOW }, NO_AI), 400, "past");
  await rejects(chat.bookVisit(member.id, ws.id, { leadId: buyer.id, listingId: condo.id, day: "2026-12-12", time: "14:00", agentName: "Nobody" }, { now: NOW }, NO_AI), 400, "unknown agent");
  const r = await chat.bookVisit(member.id, ws.id, { leadId: buyer.id, listingId: condo.id, day: "2026-12-12", time: "14:00", agentUserId: owner.id }, { now: NOW }, NO_AI);
  visit = r.visit;
  assert.equal(r.clash, null);
  assert.equal(visit.startsAt, "2026-12-12T06:00:00.000Z");
  assert.equal(visit.agentName, "Owner Agent");
  assert.equal(visit.propertyText, "T condo, Tampines");
  assert.deepEqual(r.messages.map((m) => [m.kind, m.status]), [["VISIT_CONFIRM", "PENDING"], ["VISIT_REMINDER", "PENDING"], ["VISIT_FEEDBACK", "PENDING"]]);
  assert.match(r.messages[0].text, /confirmed for Sat, 12 Dec 2026, 2:00\s?pm SGT\. Owner Agent will meet you/i);
  assert.equal((await prisma.reaLead.findUnique({ where: { id: buyer.id } })).status, "VISIT_BOOKED");
});

await check("double booking the same agent within an hour warns first", async () => {
  const warm = await service.createLead(owner.id, ws.id, lead({ name: "Warm Lead", phone: "8666 7777", budgetSgd: 650_000, location: "Punggol", propertyType: "HDB", timeline: "M6", purpose: "OWN_STAY", payment: ["LOAN"] }));
  assert.equal(warm.lead.band, "WARM");
  const input = { leadId: warm.lead.id, propertyText: "Punggol flat", day: "2026-12-12", time: "14:30", agentName: "owner agent" };
  const clash = await chat.bookVisit(member.id, ws.id, input, { now: NOW }, NO_AI);
  assert.equal(clash.visit, null);
  assert.equal(clash.clash.id, visit.id);
  assert.equal(await prisma.reaVisit.count({ where: { workspaceId: ws.id } }), 1);
  const typed = await chat.bookVisit(member.id, ws.id, { ...input, agentName: "Typed Agent" }, { now: NOW }, NO_AI);
  assert.equal(typed.visit.agentName, "Typed Agent");
  const forced = await chat.bookVisit(member.id, ws.id, input, { now: NOW, confirmClash: true }, NO_AI);
  assert.ok(forced.visit);
  const week = await chat.listVisits(member.id, ws.id, "2026-12-07", "2026-12-14");
  assert.equal(week.length, 3);
  // Cancelling rejects that visit's waiting messages.
  await chat.setVisitStatus(member.id, ws.id, forced.visit.id, "CANCELLED");
  assert.equal(await prisma.reaMessage.count({ where: { visitId: forced.visit.id, status: "PENDING" } }), 0);
  assert.equal((await chat.listVisits(member.id, ws.id, "2026-12-07", "2026-12-14")).length, 2);
});

// ---------------------------------------------------------------- dashboard, commission, export

await check("the dashboard counts real rows and feeds all 8 systems", async () => {
  const d = await service.getDashboard(member.id, ws.id, NOW);
  assert.equal(d.canManage, false);
  assert.equal(d.counts.leads, await prisma.reaLead.count({ where: { workspaceId: ws.id } }));
  assert.equal(d.counts.hot + d.counts.warm + d.counts.cold + d.counts.unscored, d.counts.leads);
  assert.equal(d.counts.visitsThisWeek, 2);
  assert.equal(d.counts.commission, null);
  assert.deepEqual(Object.keys(d.systems), ["marketing", "sales", "product", "operations", "finance", "hr", "it", "legal"]);
  assert.match(d.systems.finance[0], /Set your commission rate/);
  assert.match(d.systems.hr.join(" "), /Owner Agent: 1 visit/);
  assert.match(d.systems.legal[1], /1 opted out, 1 do not contact/);
  assert.equal(d.awaiting.length, d.counts.awaitingApproval);
  await service.saveSettings(owner.id, ws.id, { commissionRate: 1 });
  const d2 = await service.getDashboard(owner.id, ws.id, NOW);
  assert.equal(d2.canManage, true);
  // HOT buyer S$1,200,000 + WARM lead S$650,000, at 1%.
  assert.equal(d2.counts.commission, 18_500);
  assert.match(d2.systems.finance[0], /S\$18,500 if every HOT and WARM lead closes \(your rate: 1%\)/);
});

await check("changing the scoring rules re-scores every lead", async () => {
  await rejects(service.saveSettings(owner.id, ws.id, { scoring: { budget: 50, readiness: 50, payment: 50, hot: 80, warm: 50 } }), 400, "does not add to 100");
  await service.saveSettings(owner.id, ws.id, { scoring: { budget: 40, readiness: 35, payment: 25, hot: 95, warm: 50 } });
  assert.equal((await prisma.reaLead.findUnique({ where: { id: buyer.id } })).band, "WARM");
  await service.saveSettings(owner.id, ws.id, { scoring: rules.DEFAULT_SCORING });
  assert.equal((await prisma.reaLead.findUnique({ where: { id: buyer.id } })).band, "HOT");
});

await check("the CSV export hides contacts of leads that must not be contacted", async () => {
  const csv = await service.exportLeadsCsv(member.id, ws.id);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 1 + (await prisma.reaLead.count({ where: { workspaceId: ws.id } })));
  assert.match(lines[0], /^Name,Phone,Email,Source,Budget \(SGD\)/);
  const optOut = lines.find((l) => l.startsWith("Opt Out"));
  assert.match(optOut, /\(hidden: not to be contacted\)/);
  assert.doesNotMatch(optOut, /83334444/);
  assert.match(lines.find((l) => l.startsWith("Synthetic Buyer")), /\+6591234567/);
  // Blocked contacts: owner or admin only. A phone stays a plain number, with no quote mark in front.
  await rejects(service.exportLeadsCsv(member.id, ws.id, true), 403, "member exports blocked contacts");
  assert.doesNotMatch(csv, /'+65/);
  const full = await service.exportLeadsCsv(owner.id, ws.id, true);
  assert.match(full.split("\r\n").find((l) => l.startsWith("Opt Out")), /\+6583334444/);
});

// ---------------------------------------------------------------- demo data

await check("Load demo leads adds 5 DEMO leads and Priya's finished story; Remove clears only them", async () => {
  const before = await prisma.reaLead.count({ where: { workspaceId: ws.id } });
  const loaded = await demo.loadDemo(owner.id, ws.id, NOW);
  assert.deepEqual(loaded, { leads: 5, listings: 6 });
  await rejects(demo.loadDemo(owner.id, ws.id, NOW), 400, "load twice");
  const demoLeads = await prisma.reaLead.findMany({ where: { workspaceId: ws.id, isDemo: true } });
  assert.equal(demoLeads.length, 5);
  // No demo lead has a phone, so "Open in WhatsApp" can never reach a real number.
  assert.ok(demoLeads.every((l) => l.phone === null && l.email.endsWith("@example.com")));
  const priya = demoLeads.find((l) => l.name === "Priya Nair");
  const d = await service.getLeadDetail(owner.id, ws.id, priya.id);
  assert.equal(d.lead.budgetSgd, 1_200_000);
  assert.equal(d.lead.location, "Tampines");
  assert.equal(d.lead.propertyType, "CONDO");
  assert.equal(d.lead.timeline, "M3");
  assert.equal(d.lead.purpose, "OWN_STAY");
  assert.deepEqual(d.lead.payment, ["CPF", "LOAN"]);
  assert.equal(d.lead.score, 91);
  assert.equal(d.lead.band, "HOT");
  assert.equal(d.messages.filter((m) => m.kind === "QUESTION").length, 6);
  assert.equal(d.messages.filter((m) => m.direction === "IN").length, 6);
  assert.equal(d.visits.length, 1);
  assert.equal(d.followUps.length, 5);
  assert.ok(d.matches.length >= 1);
  const touched = new Set(d.events.flatMap((e) => e.systems));
  for (const s of ["marketing", "sales", "operations", "finance"]) assert.ok(touched.has(s), `Priya's timeline updates ${s}`);
  const wei = demoLeads.find((l) => l.name === "Wei Ling Koh");
  await rejects(chat.draftNextMessage(owner.id, ws.id, wei.id, { consentTick: true }, NO_AI), 409, "demo do-not-contact lead");
  const dash = await service.getDashboard(owner.id, ws.id, NOW);
  assert.equal(dash.hasDemo, true);

  const removed = await demo.removeDemo(owner.id, ws.id);
  assert.deepEqual(removed, { leads: 5, listings: 6 });
  assert.equal(await prisma.reaLead.count({ where: { workspaceId: ws.id } }), before);
  assert.equal(await prisma.reaMessage.count({ where: { workspaceId: ws.id, leadId: priya.id } }), 0);
  assert.equal((await service.activeListings(ws.id)).length, 2);
});

await check("another workspace's rows cannot be reached by id", async () => {
  await setPackEnabled(offWs.id, owner.id, "property_agent", true);
  await rejects(service.getLeadDetail(owner.id, offWs.id, buyer.id), 404, "lead from another workspace");
  await rejects(chat.decideMessage(owner.id, offWs.id, q1.id, { decision: "APPROVE" }), 404, "message from another workspace");
  await rejects(chat.setVisitStatus(owner.id, offWs.id, visit.id, "DONE"), 404, "visit from another workspace");
  await rejects(service.removeListing(owner.id, offWs.id, condo.id), 404, "listing from another workspace");
});

// ---------------------------------------------------------------- Gmail, Brain, n8n

await check("Check Gmail: owner only, read only, nothing saved, AI details checked against the email", async () => {
  const fakeMail = { success: true, data: { messages: [
    { id: "m1", from: '"Tan Buyer" <tan.buyer@example.com>', subject: "Enquiry: condo in Tampines", snippet: "Hi, I am interested in a condo in Tampines. Budget S$1.2m. Call me at 9123 0000.", date: "Mon, 7 Dec 2026" },
    { id: "m2", from: "Newsletter <news@example.com>", subject: "Property market news", snippet: "This week in property.", date: "Mon, 7 Dec 2026" },
    { id: "m3", from: "no address here", subject: "viewing", snippet: "x", date: "" },
  ] } };
  const calls = [];
  const executeTool = async (call) => (calls.push(call), fakeMail);
  await rejects(gmail.checkGmailEnquiries(member.id, ws.id, { executeTool, ai: NO_AI }), 403, "member reads Gmail");
  await rejects(gmail.checkGmailEnquiries(owner.id, ws.id, { executeTool, ai: NO_AI }), 409, "Gmail not connected");
  assert.equal(calls.length, 0);
  const def = await prisma.connectorDefinition.create({ data: { key: "google_gmail", name: "Gmail", description: "test", category: "COMMUNICATION", authType: "OAUTH2" } });
  await prisma.connectorConnection.create({ data: { workspaceId: ws.id, connectorDefinitionId: def.id, connectedByUserId: owner.id, displayName: "Gmail", encryptedCredentialData: "test" } });
  const before = await prisma.reaLead.count({ where: { workspaceId: ws.id } });

  const plain = await gmail.checkGmailEnquiries(owner.id, ws.id, { executeTool, ai: NO_AI });
  assert.equal(plain.usedAi, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].toolKey, "gmail.search_messages");
  assert.deepEqual(plain.enquiries.map((e) => e.messageId), ["m1", "m2"]);
  assert.deepEqual(plain.enquiries[0].suggested, { name: "Tan Buyer", phone: "+6591230000", budgetSgd: 1_200_000, location: null, propertyType: "CONDO" });
  assert.equal(plain.enquiries[0].email, "tan.buyer@example.com");

  // The AI drops the newsletter. Its invented phone and location are not in the email, so they are not used.
  const reply = JSON.stringify({ items: [
    { n: 1, isEnquiry: true, name: "Tan Buyer", phone: "8999 9999", budget: "S$1.2m", location: "Bishan", propertyType: "Landed" },
    { n: 2, isEnquiry: false },
  ] });
  const withAi = await gmail.checkGmailEnquiries(owner.id, ws.id, { executeTool, ai: fakeAi(reply) });
  assert.equal(withAi.usedAi, true);
  assert.deepEqual(withAi.enquiries.map((e) => e.messageId), ["m1"]);
  assert.deepEqual(withAi.enquiries[0].suggested, { name: "Tan Buyer", phone: "+6591230000", budgetSgd: 1_200_000, location: null, propertyType: "CONDO" });
  const real = JSON.stringify({ items: [{ n: 1, isEnquiry: true, name: "", phone: "", budget: "", location: "Tampines", propertyType: "" }] });
  assert.equal((await gmail.checkGmailEnquiries(owner.id, ws.id, { executeTool, ai: fakeAi(real) })).enquiries[0].suggested.location, "Tampines");

  assert.equal(await prisma.reaLead.count({ where: { workspaceId: ws.id } }), before);
  await rejects(gmail.checkGmailEnquiries(owner.id, ws.id, { executeTool: async () => ({ success: false }), ai: NO_AI }), 409, "Gmail read fails");
  assert.deepEqual(gmail.parseFrom("plain@example.com"), { name: "plain", email: "plain@example.com" });
});

await check("Import from NEXUS Brain suggests only; a price comes only from the file's own text", async () => {
  const search = async () => [
    { documentId: "d1", documentTitle: "Tampines listing sheet", chunkIndex: 0, excerpt: "3-bed condo in Tampines, 1,050 sqft, asking S$1,150,000.", citation: "[Tampines listing sheet]" },
    { documentId: "d2", documentTitle: "Notes", chunkIndex: 2, excerpt: "A 4-room HDB flat near the MRT, 990 sqft.", citation: "[Notes]" },
  ];
  await rejects(brain.suggestListingsFromBrain(outsider.id, ws.id, { search }), 403, "outsider");
  const before = (await service.activeListings(ws.id)).length;
  const out = await brain.suggestListingsFromBrain(member.id, ws.id, { search });
  assert.deepEqual(out.map((s) => s.suggested), [
    { title: "Tampines listing sheet", propertyType: "CONDO", priceSgd: 1_150_000, area: "" },
    { title: "Notes", propertyType: "HDB", priceSgd: null, area: "" },
  ]);
  assert.equal((await service.activeListings(ws.id)).length, before);
  const saved = await service.createListing(member.id, ws.id, { title: "Tampines listing sheet", propertyType: "CONDO", area: "Tampines", priceSgd: 1_150_000 }, "BRAIN");
  assert.equal(saved.source, "BRAIN");
  await service.removeListing(member.id, ws.id, saved.id);
});

await check("the two n8n workflows export as importable files with no credentials", () => {
  assert.deepEqual(workflows.WORKFLOWS.map((w) => w.key), ["lead_capture", "visits_follow_ups"]);
  const tools = new Set();
  for (const w of workflows.WORKFLOWS) {
    const file = JSON.parse(JSON.stringify(workflows.toN8nJson(w)));
    assert.equal(file.active, false);
    assert.equal(file.settings.timezone, "Asia/Singapore");
    const names = file.nodes.map((n) => n.name);
    assert.equal(new Set(names).size, names.length, "node names are unique");
    assert.equal(new Set(file.nodes.map((n) => n.id)).size, names.length, "node ids are unique");
    for (const n of file.nodes) {
      assert.match(n.type, /^n8n-nodes-base\.[a-zA-Z]+$/);
      assert.equal(typeof n.typeVersion, "number");
      assert.equal(n.position.length, 2);
      assert.equal(n.credentials, undefined, "no credentials in the file");
    }
    for (const [from, out] of Object.entries(file.connections)) {
      assert.ok(names.includes(from), `connection from a real node: ${from}`);
      for (const branch of out.main) for (const link of branch) assert.ok(names.includes(link.node), `connection to a real node: ${link.node}`);
    }
    for (const e of w.edges) assert.ok(names.includes(e.from) && names.includes(e.to));
    // Every decision has a Yes and a No path; every outbound message waits for approval first.
    for (const n of w.nodes.filter((x) => x.kind === "decision")) assert.equal(file.connections[n.name].main.length, 2, `${n.name} has two paths`);
    for (const send of w.nodes.filter((x) => x.tool === "WhatsApp Cloud API" && x.kind === "action")) {
      // A send step is only reached from the Yes side of an "approved?" check, which only follows an approval step.
      const into = w.edges.filter((e) => e.to === send.name);
      assert.equal(into.length, 1, `${send.name} has one way in`);
      assert.equal(into[0].label, "Yes");
      const gate = w.nodes.find((x) => x.name === into[0].from);
      assert.equal(gate.kind, "decision");
      assert.match(JSON.stringify(gate.n8n.parameters), /body\.approved === true/);
      assert.deepEqual(w.edges.filter((e) => e.to === gate.name).map((e) => w.nodes.find((x) => x.name === e.from).kind), ["approval"], `${gate.name} only follows an approval`);
      assert.match(JSON.stringify(send.n8n.parameters), /\$json\.body\.approvedText/);
    }
    // Every AI draft step is reached only through a consent or opt-out check.
    for (const draft of w.nodes.filter((x) => x.kind === "ai")) {
      for (const e of w.edges.filter((x) => x.to === draft.name)) assert.equal(w.nodes.find((x) => x.name === e.from).kind, "decision", `${draft.name} is behind a check`);
    }
    const text = JSON.stringify(file);
    assert.doesNotMatch(text, /sk-ant|Bearer |api[_-]?key"\s*:|x-api-key/i);
    for (const n of w.nodes) tools.add(n.tool);
    assert.match(workflows.workflowFileName(w), /^nexus-real-estate-[a-z-]+\.n8n\.json$/);
  }
  assert.deepEqual([...tools].sort(), rules.TOOL_STACK.map((t) => t.name.replace(" / CRM", "")).sort());
});

// ---------------------------------------------------------------- Property Agent Assistant, Business Systems

await check("the helper's tools: pack gate, no buyer contacts to the AI, add lead and book visit only after approval", async () => {
  const { RealEstateConnector } = await import("../lib/nexus/connectors/adapters/real-estate/real-estate.connector.ts");
  const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
  const { pendingActions } = await import("../lib/nexus/connectors/pending-actions.ts");
  const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
  const connector = new RealEstateConnector();
  assert.ok(connectorRegistry.list().some((c) => c.key === "real_estate_automator" && c.authType === "NO_AUTH"));
  const keys = connector.listTools().map((t) => t.key);
  assert.deepEqual(keys, ["realestate.overview", "realestate.leads", "realestate.lead", "realestate.listings", "realestate.draft_message", "realestate.add_lead", "realestate.book_visit"]);
  // Only the Property Agent Assistant gets these tools, and it gets nothing else from connectors.
  const all = [...keys, "gmail.send_message", "gmail.search_messages", "whatsapp.send_message", "invoice.create"];
  assert.deepEqual(filterConnectorToolKeysForRole("property_agent_assistant", all), keys);
  for (const other of ["general", "operations", "customer_reply_helper", "email_writer", "nb-sales-pipeline"]) assert.deepEqual(filterConnectorToolKeysForRole(other, keys), [], `${other} gets no Real Estate tools`);

  const ctx = (userId, workspaceId = ws.id) => ({ workspaceId, userId, connectionId: "public_virtual", credentials: {} });
  const none = await prisma.workspace.create({ data: { name: "No Pack", slug: "no-pack", type: "BUSINESS", ownerId: owner.id } });
  await prisma.workspaceMember.create({ data: { workspaceId: none.id, userId: owner.id, role: "OWNER" } });
  const off = await connector.executeTool("realestate.overview", ctx(owner.id, none.id), {});
  assert.equal(off.success, false);
  assert.match(off.error.message, /Property Agent Pack/);
  assert.equal((await connector.executeTool("realestate.leads", ctx(outsider.id), {})).success, false);

  const overview = await connector.executeTool("realestate.overview", ctx(member.id), {});
  assert.equal(overview.success, true);
  assert.equal(overview.data.leads, await prisma.reaLead.count({ where: { workspaceId: ws.id } }));
  const hot = await connector.executeTool("realestate.leads", ctx(member.id), { band: "HOT" });
  assert.deepEqual(hot.data.leads.map((l) => l.name), ["Synthetic Buyer"]);
  const one = await connector.executeTool("realestate.lead", ctx(member.id), { lead: "synthetic buyer" });
  assert.equal(one.data.score, 91);
  assert.equal((await connector.executeTool("realestate.lead", ctx(member.id), { lead: "nobody here" })).error.code, "NOT_FOUND");
  // Phone numbers and emails never go back to the AI.
  const sent = JSON.stringify([overview.data, hot.data, one.data, (await connector.executeTool("realestate.leads", ctx(member.id), {})).data]);
  assert.doesNotMatch(sent, /\+65\d{8}|@nexus\.test|@example\.com/);
  const blocked = await connector.executeTool("realestate.draft_message", ctx(member.id), { lead: "Opt Out" });
  assert.equal(blocked.success, false);
  assert.match(blocked.error.message, /opted out/);

  // Add a lead from the chat: queued, nothing saved, then saved when the owner approves.
  const before = await prisma.reaLead.count({ where: { workspaceId: ws.id } });
  assert.equal((await connector.executeTool("realestate.add_lead", ctx(member.id), { name: "Chat Lead", source: "WEBSITE" })).error.code, "NEEDS_CONTACT");
  const asked = await connector.executeTool("realestate.add_lead", ctx(member.id), { name: "Chat Lead", phone: "8777 1111", source: "WEBSITE" });
  assert.match(asked.data.message, /NOT added yet/);
  assert.equal(await prisma.reaLead.count({ where: { workspaceId: ws.id } }), before);
  const pending = await prisma.pendingAction.findUnique({ where: { id: asked.data.approvalId } });
  assert.equal(pending.status, "PENDING");
  assert.equal(pending.connectorKey, "real_estate_automator");
  const approved = await pendingActions.approveAndExecute({ id: pending.id, workspaceId: ws.id, userId: owner.id });
  assert.equal(approved.status, "EXECUTED");
  const added = await prisma.reaLead.findFirst({ where: { workspaceId: ws.id, name: "Chat Lead" } });
  assert.equal(added.phone, "+6587771111");
  assert.equal(added.consent, "NOT_RECORDED");
  // Asking again for the same phone is approved but not saved twice.
  const dup = await connector.executeTool("realestate.add_lead", ctx(member.id), { name: "Chat Lead Again", phone: "87771111", source: "WEBSITE" });
  const dupRun = await connector.executeApproved("realestate.add_lead_save", ctx(owner.id), JSON.parse((await prisma.pendingAction.findUnique({ where: { id: dup.data.approvalId } })).inputJson));
  assert.equal(dupRun.success, false);
  assert.match(dupRun.error.message, /already has this phone or email/);

  // Book a visit from the chat: HOT or WARM only, a known agent, queued until approved.
  assert.equal((await connector.executeTool("realestate.book_visit", ctx(member.id), { lead: "Chat Lead", property: "x", day: "2099-01-05", time: "10:00", agentName: "Owner Agent" })).error.code, "NOT_READY");
  assert.equal((await connector.executeTool("realestate.book_visit", ctx(member.id), { lead: "Synthetic Buyer", property: "x", day: "2099-01-05", time: "10:00", agentName: "Nobody" })).error.code, "UNKNOWN_AGENT");
  const visits = await prisma.reaVisit.count({ where: { workspaceId: ws.id } });
  const visitAsk = await connector.executeTool("realestate.book_visit", ctx(member.id), { lead: "Synthetic Buyer", property: "Tampines condo", day: "2099-01-05", time: "10:00", agentName: "typed agent" });
  assert.match(visitAsk.data.message, /NOT booked yet/);
  assert.equal(await prisma.reaVisit.count({ where: { workspaceId: ws.id } }), visits);
  await pendingActions.approveAndExecute({ id: visitAsk.data.approvalId, workspaceId: ws.id, userId: owner.id });
  assert.equal(await prisma.reaVisit.count({ where: { workspaceId: ws.id } }), visits + 1);
  assert.equal((await connector.executeApproved("realestate.delete_everything", ctx(owner.id), {})).success, false);
});

await check("the helper is registered, routed narrowly, answers by code when the pack is off, and is never auto-added", async () => {
  const { nexusBotRegistry, initializeNexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");
  initializeNexusBotRegistry?.();
  const agent = nexusBotRegistry.get("property_agent_assistant");
  assert.equal(agent.name, "Property Agent Assistant");
  assert.ok(agent.optionalTools.every((k) => k.startsWith("realestate.")));
  const originalResolve = connectionService.resolveActiveProvider;
  let calls = 0;
  try {
    connectionService.resolveActiveProvider = async workspaceId => {
      assert.equal(workspaceId, offWs.id);
      calls++;
      return fakeAi("Check the leads list before drafting a reply.").resolveProvider();
    };
    const onReply = await agent.execute({ userId: owner.id, workspaceId: offWs.id, task: "which leads are hot?" });
    assert.equal(onReply.status, "COMPLETED");
    assert.equal(calls, 1, "the enabled helper uses the controlled fake provider");
    await setPackEnabled(offWs.id, owner.id, "property_agent", false);
    const packOff = await agent.execute({ userId: owner.id, workspaceId: offWs.id, task: "which leads are hot?" });
    assert.match(packOff.content, /Property Agent Pack, which is switched off/);
    assert.equal(calls, 1, "a disabled pack cannot invoke a provider");
  } finally {
    connectionService.resolveActiveProvider = originalResolve;
  }

  const { smallBusinessAgentFor } = await import("../lib/nexus/router/small-business-intent.ts");
  for (const q of ["which of my leads are hot?", "show my hot leads", "book a site visit for Priya on Saturday", "what follow-ups are due today for my leads?", "add Tan as a new lead", "open real estate automator"]) assert.equal(smallBusinessAgentFor(q), "property_agent_assistant", q);
  for (const q of ["summarise my email", "write a quote for a kitchen", "what is the weather", "lead the meeting tomorrow", "write a Facebook post about our new condo listing"]) assert.notEqual(smallBusinessAgentFor(q), "property_agent_assistant", q);
  assert.equal(smallBusinessAgentFor("reply to this customer: I am interested in the condo"), "customer_reply_helper");

  const agents = await import("../lib/workspaces/agent.service.ts");
  await agents.ensureDefaultStarterWorkforce(ws.id, owner.id);
  await agents.deployNewCatalogueAgents(ws.id, owner.id);
  const inTeam = () => prisma.agentDeployment.count({ where: { workspaceId: ws.id, status: "DEPLOYED", agentDefinition: { key: "property_agent_assistant" } } });
  assert.equal(await inTeam(), 0, "not added automatically");
  assert.ok((await prisma.agentDeployment.count({ where: { workspaceId: ws.id } })) > 10, "the other helpers were added");
  await rejects(agents.addPackAgent(ws.id, member.id, "property_agent_assistant"), 403, "member adds the helper");
  await agents.addPackAgent(ws.id, owner.id, "property_agent_assistant");
  await agents.addPackAgent(ws.id, owner.id, "property_agent_assistant");
  assert.equal(await inTeam(), 1);
});

await check("Business Systems cards show the Real Estate block only while the pack is on", async () => {
  const systems = await import("../lib/nexus/systems/service.ts");
  const on = await systems.getSystemsPage(owner.id, ws.id, NOW);
  if (on.systems.length) {
    assert.equal(on.systems.length, 8);
    for (const sys of on.systems) assert.ok(sys.fromRealEstate.length >= 1, `${sys.key} has Real Estate lines`);
    assert.match(on.systems.find((x) => x.key === "sales").fromRealEstate[0], /HOT/);
  }
  const off = await systems.getSystemsPage(owner.id, offWs.id, NOW);
  for (const sys of off.systems) assert.deepEqual(sys.fromRealEstate, []);
});

// ---------------------------------------------------------------- fixes from the Vikram, Durga and Nila reviews

await check("review: buyer replies are not misread as budgets, timelines, purposes, places or loans", () => {
  assert.equal(rules.parseBudget("Hi please call me at 91234567 thanks"), null);
  assert.equal(rules.parseBudget("Looking to move in 3m"), null);
  assert.equal(rules.parseBudget("We have 2 kids, budget about 900k"), 900_000);
  assert.equal(rules.parseBudget("around 1.2m"), 1_200_000);
  assert.equal(rules.parseTimeline("Hi I am staying in Tampines now and saw your Facebook ad"), null);
  assert.equal(rules.parseTimeline("Looking to move in 3m"), "M3");
  assert.equal(rules.parsePurpose("Hi I am staying in Tampines now and saw your Facebook ad"), null);
  assert.equal(rules.parsePurpose("For our own stay."), "OWN_STAY");
  assert.deepEqual(rules.parseAnswer("location", "ok thanks"), {});
  assert.deepEqual(rules.parseAnswer("location", "Tampines"), { location: "Tampines" });
  assert.deepEqual(rules.parsePayment("I work at a bank in Raffles Place"), []);
  assert.deepEqual(rules.parsePayment("CPF and a bank loan."), ["CPF", "LOAN"]);
});

await check("review: stop words and rule questions are caught in more wordings, without false alarms", () => {
  for (const stop of ["STOP", "please stop", "pls dont msg me anymore", "no more messages please", "leave me alone", "请不要再发信息给我", "Tolong berhenti hantar mesej", "Not interested, thanks"]) assert.equal(rules.asksToOptOut(stop), true, stop);
  for (const fine of ["I am not interested in HDB, only condo please", "Somewhere near the bus stop at Tampines", "Tampines"]) assert.equal(rules.asksToOptOut(fine), false, fine);
  for (const q of ["I want to know my loan eligibility", "Tell me how CPF works for the downpayment", "Need advice on ABSD", "我可以用公积金吗？", "How much CPF can I use?"]) assert.equal(rules.asksRegulatedQuestion(q), true, q);
  assert.equal(rules.asksRegulatedQuestion("CPF and a bank loan."), false);

});


await check("review: a buyer who opted out cannot come back through Add anyway, and the block follows the phone", async () => {
  const first = (await service.createLead(owner.id, ws.id, { name: "Stop One", phone: "8765 4321", source: "WEBSITE", consent: "YES" })).lead;
  const twin = (await service.createLead(owner.id, ws.id, { name: "Stop Twin", phone: "87654321", source: "FACEBOOK", consent: "YES" }, "ADD_ANYWAY")).lead;
  await chat.buyerSays(owner.id, ws.id, first.id, "please stop", {}, NO_AI);
  const twinAfter = await prisma.reaLead.findUnique({ where: { id: twin.id } });
  assert.equal(twinAfter.doNotContact, true, "the twin lead is blocked too");
  await rejects(chat.draftNextMessage(owner.id, ws.id, twin.id, {}, NO_AI), 409, "draft to the twin");
  await rejects(service.createLead(owner.id, ws.id, { name: "Stop Again", phone: "+65 8765 4321", source: "WEBSITE", consent: "YES" }, "ADD_ANYWAY"), 409, "add anyway after opt-out");
  // Undoing a block: owner or admin only, and it is written down. Deleting a blocked lead: the same.
  await rejects(service.updateLead(member.id, ws.id, first.id, { optedOut: false }), 403, "member clears opt-out");
  await rejects(service.deleteLead(member.id, ws.id, first.id), 403, "member deletes a blocked lead");
  await service.updateLead(owner.id, ws.id, first.id, { optedOut: false });
  const events = await prisma.reaEvent.findMany({ where: { leadId: first.id, step: "BLOCK_CLEARED" } });
  assert.equal(events.length, 1);
  assert.match(events[0].text, /Owner Agent/);
  await service.deleteLead(owner.id, ws.id, twin.id);
  await service.deleteLead(owner.id, ws.id, first.id);
});

await check("review: DEMO listings never score, match or get booked for a real lead", async () => {
  const realListings = await prisma.reaListing.findMany({ where: { workspaceId: ws.id, active: true, isDemo: false }, select: { id: true } });
  await prisma.reaListing.updateMany({ where: { id: { in: realListings.map((l) => l.id) } }, data: { active: false } });
  const lead = (await service.createLead(owner.id, ws.id, { name: "Real Buyer", phone: "8111 2222", source: "WEBSITE", consent: "YES", budgetSgd: 1_200_000, location: "Tampines", propertyType: "CONDO", timeline: "M3", purpose: "OWN_STAY", payment: ["CPF", "LOAN"] })).lead;
  const before = (await prisma.reaLead.findUnique({ where: { id: lead.id } })).score;
  await demo.loadDemo(owner.id, ws.id, NOW);
  const after = await prisma.reaLead.findUnique({ where: { id: lead.id } });
  assert.equal(after.score, before, "demo listings did not change a real lead's score");
  const detail = await service.getLeadDetail(owner.id, ws.id, lead.id);
  assert.equal(JSON.stringify(detail).includes("DEMO Tampines"), false, "no demo listing is shown for a real lead");
  const demoListing = await prisma.reaListing.findFirst({ where: { workspaceId: ws.id, isDemo: true } });
  if (after.band === "HOT" || after.band === "WARM") await rejects(chat.bookVisit(owner.id, ws.id, { leadId: lead.id, listingId: demoListing.id, propertyText: "", day: "2026-12-20", time: "10:00", agentUserId: owner.id, agentName: "" }, { now: NOW }, NO_AI), 400, "visit on a demo listing");
  await demo.removeDemo(owner.id, ws.id);
  await service.deleteLead(owner.id, ws.id, lead.id);
  await prisma.reaListing.updateMany({ where: { id: { in: realListings.map((l) => l.id) } }, data: { active: true } });
});

await check("review: follow-ups: no approving while paused, one catch-up message, none for a lost lead", async () => {
  const lead = (await service.createLead(owner.id, ws.id, { name: "Follow Fix", phone: "6700 1001", source: "WEBSITE", consent: "YES" })).lead;
  const q = await chat.draftNextMessage(owner.id, ws.id, lead.id, {}, NO_AI);
  await chat.decideMessage(owner.id, ws.id, q.id, { decision: "APPROVE" }, NOW);
  const day15 = new Date(NOW.getTime() + 15 * 24 * 3600 * 1000);
  const steps = await prisma.reaFollowUp.findMany({ where: { leadId: lead.id, status: "DUE" }, orderBy: { dayOffset: "asc" } });
  assert.deepEqual(steps.map((x) => x.dayOffset), [1, 3, 7, 14]);
  const msg = await chat.draftFollowUp(owner.id, ws.id, steps[3].id, day15, NO_AI);
  const left = await prisma.reaFollowUp.findMany({ where: { leadId: lead.id, status: "DUE" } });
  assert.equal(left.length, 0, "the missed days were skipped, not queued");
  await prisma.reaLead.update({ where: { id: lead.id }, data: { followUpPaused: true } });
  await rejects(chat.decideMessage(owner.id, ws.id, msg.id, { decision: "APPROVE" }, day15), 409, "approve a follow-up while paused");

  const lost = (await service.createLead(owner.id, ws.id, { name: "Lost Lead", phone: "6700 1002", source: "WEBSITE", consent: "YES" })).lead;
  const q2 = await chat.draftNextMessage(owner.id, ws.id, lost.id, {}, NO_AI);
  await chat.decideMessage(owner.id, ws.id, q2.id, { decision: "APPROVE" }, NOW);
  await service.updateLead(owner.id, ws.id, lost.id, { status: "LOST" });
  assert.equal(await prisma.reaFollowUp.count({ where: { leadId: lost.id, status: { in: ["DUE", "DRAFTED"] } } }), 0);
  await service.deleteLead(owner.id, ws.id, lead.id);
  await service.deleteLead(owner.id, ws.id, lost.id);
});

await check("review: an answered question that was still waiting is dropped, and the next one is drafted", async () => {
  const lead = (await service.createLead(owner.id, ws.id, { name: "Stale Question", phone: "6700 1003", source: "WEBSITE", consent: "YES" })).lead;
  const q1 = await chat.draftNextMessage(owner.id, ws.id, lead.id, {}, NO_AI);
  assert.equal(q1.questionKey, "budget");
  const res = await chat.buyerSays(owner.id, ws.id, lead.id, "My budget is 1.2m", {}, NO_AI);
  assert.equal((await prisma.reaMessage.findUnique({ where: { id: q1.id } })).status, "REJECTED");
  assert.equal(res.next.questionKey, "location");
  await service.deleteLead(owner.id, ws.id, lead.id);
});

await check("review: non-English drafts are checked in the language the buyer would get", async () => {
  const bad = fakeAi(JSON.stringify({ text: "这个单位只要 S$999,999，保证升值 20%。详情 https://example.com/x", english: "May I know your budget in SGD?" }));
  const runtime = await ai.resolveAi(ws.id, owner.id, bad);
  const draft = await ai.draftMessage(runtime, { base: rules.QUESTION_TEMPLATE.budget, language: "ZH", leadName: "Test", profile: { agentName: "", agency: "", areas: "", tone: "" }, listings: [], history: [] });
  assert.equal(draft.source, "TEMPLATE");
});

connectionService.resolveActiveProvider = defaultProvider;
globalThis.fetch = realFetch;
await prisma.$disconnect();
fs.rmSync(TMP, { recursive: true, force: true });
assert.equal(attempts, 0, "the fixture must not attempt any provider HTTP request");
console.log(`\n${passed} checks passed`);
