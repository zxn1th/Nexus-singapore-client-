import { z } from "zod";

/**
 * Real Estate Automator (Property Agent Pack): pure rules, no server imports, so the page, the API,
 * the helper's tools and the tests share them.
 *
 * Scoring, the 6 questions, the duplicate check, the PDPA blocks and the follow-up days are fixed in
 * code. The AI may only reword a message; it never decides a score, a price or who may be contacted.
 * All money is SGD. All days and times are Singapore time (UTC+8, no daylight saving).
 *   npm run test:real-estate
 */

export const PACK_KEY = "property_agent";

export const PROPERTY_TYPES = ["HDB", "CONDO", "LANDED", "EC"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export const PROPERTY_TYPE_LABEL: Record<PropertyType, string> = { HDB: "HDB", CONDO: "Condo", LANDED: "Landed", EC: "EC" };

export const LEAD_SOURCES = ["FACEBOOK", "WEBSITE", "WHATSAPP", "GMAIL"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const SOURCE_LABEL: Record<LeadSource, string> = { FACEBOOK: "Facebook", WEBSITE: "Website", WHATSAPP: "WhatsApp", GMAIL: "Gmail" };

export const LANGUAGES = ["EN", "ZH", "MS", "TA"] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<Language, string> = { EN: "English", ZH: "Mandarin", MS: "Malay", TA: "Tamil" };

export const TIMELINES = ["NOW", "M3", "M6", "M12", "LATER"] as const;
export type Timeline = (typeof TIMELINES)[number];
export const TIMELINE_LABEL: Record<Timeline, string> = { NOW: "Within 1 month", M3: "Within 3 months", M6: "Within 6 months", M12: "Within 12 months", LATER: "Later than 12 months" };

export const PURPOSES = ["OWN_STAY", "INVESTMENT"] as const;
export type Purpose = (typeof PURPOSES)[number];
export const PURPOSE_LABEL: Record<Purpose, string> = { OWN_STAY: "Own stay", INVESTMENT: "Investment" };

export const PAYMENTS = ["CASH", "CPF", "LOAN"] as const;
export type Payment = (typeof PAYMENTS)[number];
export const PAYMENT_LABEL: Record<Payment, string> = { CASH: "Cash", CPF: "CPF", LOAN: "Loan" };

export const CONSENTS = ["YES", "NO", "NOT_RECORDED"] as const;
export type Consent = (typeof CONSENTS)[number];

export const LEAD_STATUSES = ["NEW", "QUALIFYING", "QUALIFIED", "VISIT_BOOKED", "CLOSED", "LOST"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const STATUS_LABEL: Record<LeadStatus, string> = { NEW: "New", QUALIFYING: "Being qualified", QUALIFIED: "Qualified", VISIT_BOOKED: "Visit booked", CLOSED: "Closed", LOST: "Lost" };

export type Band = "HOT" | "WARM" | "COLD";

export const MAX_LEADS = 2000;
export const MAX_LISTINGS = 500;
export const MAX_NAME = 80;
export const MAX_TEXT = 200;
export const MAX_MESSAGE = 1000;
export const MAX_EXTRA_AGENTS = 20;
/** Follow-ups go out on these days after the first approved message. */
export const FOLLOW_UP_DAYS = [0, 1, 3, 7, 14] as const;

export class ReaInputError extends Error {
  statusCode = 400;
}
/** The lead may not be contacted (PDPA flags). */
export class ReaBlockedError extends Error {
  statusCode = 409;
}

// ---------------------------------------------------------------- dates (Singapore)

const DAY_MS = 24 * 3600 * 1000;
const SG_OFFSET_MS = 8 * 3600 * 1000;

export function sgDay(at: Date): string {
  return new Date(at.getTime() + SG_OFFSET_MS).toISOString().slice(0, 10);
}
export function sgTime(at: Date): string {
  return new Date(at.getTime() + SG_OFFSET_MS).toISOString().slice(11, 16);
}
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
export function mondayOf(day: string): string {
  const at = new Date(`${day}T00:00:00Z`);
  return addDays(day, -((at.getUTCDay() + 6) % 7));
}
/** A Singapore day and time ("2026-12-12", "14:00") as an instant. */
export function sgInstant(day: string, time: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) throw new ReaInputError("Pick a date and a time.");
  const at = new Date(`${day}T${time}:00+08:00`);
  // "2026-02-31" parses in some engines by rolling over: the day must survive the round trip.
  if (Number.isNaN(at.getTime()) || sgDay(at) !== day || sgTime(at) !== time) throw new ReaInputError("That date or time is not valid.");
  return at;
}
/** "Sat 12 Dec 2026, 2:00 pm SGT". */
export function sgWhen(at: Date): string {
  const text = new Intl.DateTimeFormat("en-SG", { timeZone: "Asia/Singapore", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
  return `${text} SGT`;
}

// ---------------------------------------------------------------- money

/** "S$1,200,000". Whole dollars only. */
export function sgd(amount: number): string {
  return `S$${Math.round(amount).toLocaleString("en-SG")}`;
}

// ---------------------------------------------------------------- phone and email

/**
 * A phone number in one form for the duplicate check and the WhatsApp link. Singapore numbers
 * (8 digits starting 3, 6, 8 or 9, with or without 65) become +65XXXXXXXX. Any other number must
 * start with + and its country code.
 */
export function normalisePhone(value: unknown): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const compact = raw.replace(/[\s\-().]/g, "");
  const local = compact.replace(/^(\+65|0065|65(?=\d{8}$))/, "");
  if (/^[3689]\d{7}$/.test(local)) return `+65${local}`;
  if (/^\+\d{8,15}$/.test(compact) && !compact.startsWith("+65")) return compact;
  throw new ReaInputError("Use a Singapore number (8 digits), or start with + and the country code.");
}

export function normaliseEmail(value: unknown): string | null {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (raw.length > 200 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/.test(raw)) throw new ReaInputError("That email address does not look right.");
  return raw;
}

/** "Open in WhatsApp": the person presses send themselves. Null when there is no phone. */
export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  if (!phone || !/^\+\d{8,15}$/.test(phone)) return null;
  return `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(text.slice(0, MAX_MESSAGE))}`;
}

// ---------------------------------------------------------------- input shapes

const line = (max: number) => z.string().trim().max(max);
// No control characters in single-line fields (they could forge lines in an export or a prompt).
const clean = (max: number) => line(max).regex(/^[^\u0000-\u001f\u007f]*$/, "Remove line breaks and special characters.");

export const LeadInput = z.object({
  name: clean(MAX_NAME).min(1, "Add the buyer's name."),
  phone: z.string().max(40).optional().default(""),
  email: z.string().max(200).optional().default(""),
  source: z.enum(LEAD_SOURCES),
  sourceNote: clean(MAX_TEXT).optional().default(""),
  language: z.enum(LANGUAGES).optional().default("EN"),
  budgetSgd: z.number().int().min(1).max(999_999_999).nullable().optional(),
  location: clean(MAX_NAME).nullable().optional(),
  propertyType: z.enum(PROPERTY_TYPES).nullable().optional(),
  timeline: z.enum(TIMELINES).nullable().optional(),
  purpose: z.enum(PURPOSES).nullable().optional(),
  payment: z.array(z.enum(PAYMENTS)).max(3).optional(),
  consent: z.enum(CONSENTS).optional().default("NOT_RECORDED"),
});
export type LeadInputValue = z.infer<typeof LeadInput>;

export const LeadPatch = z.object({
  name: clean(MAX_NAME).min(1).optional(),
  language: z.enum(LANGUAGES).optional(),
  budgetSgd: z.number().int().min(1).max(999_999_999).nullable().optional(),
  location: clean(MAX_NAME).nullable().optional(),
  propertyType: z.enum(PROPERTY_TYPES).nullable().optional(),
  timeline: z.enum(TIMELINES).nullable().optional(),
  purpose: z.enum(PURPOSES).nullable().optional(),
  payment: z.array(z.enum(PAYMENTS)).max(3).optional(),
  consent: z.enum(CONSENTS).optional(),
  optedOut: z.boolean().optional(),
  doNotContact: z.boolean().optional(),
  needsAnswer: z.boolean().optional(),
  status: z.enum(LEAD_STATUSES).optional(),
  assignedTo: clean(MAX_NAME).nullable().optional(),
});
export type LeadPatchValue = z.infer<typeof LeadPatch>;

export const ListingInput = z.object({
  title: clean(MAX_NAME).min(1, "Give the listing a short name."),
  propertyType: z.enum(PROPERTY_TYPES),
  area: clean(MAX_NAME).min(1, "Add the area."),
  priceSgd: z.number().int().min(1, "Add your asking price in SGD.").max(999_999_999),
  bedrooms: z.number().int().min(0).max(20).nullable().optional(),
  sizeSqft: z.number().int().min(1).max(100_000).nullable().optional(),
  notes: line(MAX_TEXT).optional().default(""),
});
export type ListingInputValue = z.infer<typeof ListingInput>;

export const ScoringRules = z
  .object({
    budget: z.number().int().min(0).max(100),
    readiness: z.number().int().min(0).max(100),
    payment: z.number().int().min(0).max(100),
    hot: z.number().int().min(1).max(100),
    warm: z.number().int().min(0).max(99),
  })
  .refine((r) => r.budget + r.readiness + r.payment === 100, "The three parts must add up to 100.")
  .refine((r) => r.warm < r.hot, "The WARM score must be lower than the HOT score.");
export type ScoringRulesValue = z.infer<typeof ScoringRules>;
/** Example rules to test. The user can change them in Settings. */
export const DEFAULT_SCORING: ScoringRulesValue = { budget: 40, readiness: 35, payment: 25, hot: 80, warm: 50 };

export const AgentProfile = z.object({
  agentName: clean(MAX_NAME).optional().default(""),
  agency: clean(MAX_NAME).optional().default(""),
  areas: clean(MAX_TEXT).optional().default(""),
  tone: clean(MAX_TEXT).optional().default(""),
});
export type AgentProfileValue = z.infer<typeof AgentProfile>;

export const SettingsInput = z.object({
  scoring: ScoringRules.optional(),
  /** Percent. Null clears it: no estimate is shown until the user types their own rate. */
  commissionRate: z.number({ invalid_type_error: "Type a number between 0.01 and 20, without the % sign." }).min(0.01, "Type a number between 0.01 and 20, without the % sign.").max(20, "Type a number between 0.01 and 20, without the % sign.").nullable().optional(),
  profile: AgentProfile.optional(),
  extraAgents: z.array(clean(MAX_NAME).min(1)).max(MAX_EXTRA_AGENTS).optional(),
});

export const VisitInput = z.object({
  leadId: z.string().min(1).max(60),
  listingId: z.string().max(60).nullable().optional(),
  propertyText: clean(MAX_TEXT).optional().default(""),
  day: z.string(),
  time: z.string(),
  agentUserId: z.string().max(60).nullable().optional(),
  agentName: clean(MAX_NAME).optional().default(""),
});
export type VisitInputValue = z.infer<typeof VisitInput>;

// ---------------------------------------------------------------- lead and listing shapes used by the rules

export interface LeadFacts {
  budgetSgd: number | null;
  location: string | null;
  propertyType: PropertyType | null;
  timeline: Timeline | null;
  purpose: Purpose | null;
  payment: Payment[];
}
export interface ListingFacts {
  id: string;
  title: string;
  propertyType: PropertyType;
  area: string;
  priceSgd: number;
  bedrooms: number | null;
  sizeSqft: number | null;
  isDemo: boolean;
}

const sameArea = (a: string | null, b: string) => Boolean(a) && a!.trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------- matching

export interface ListingMatch {
  listing: ListingFacts;
  /** Why it matched, in plain words. */
  why: string;
  rank: number;
}

/**
 * The agent's own listings that fit a buyer: same property type, at or under the budget (or up to
 * 10% over, said plainly), same area first. Never invents a listing and never changes a price.
 */
export function matchListings(lead: LeadFacts, listings: ListingFacts[], limit = 5): ListingMatch[] {
  if (!lead.propertyType && !lead.location && !lead.budgetSgd) return [];
  const out: ListingMatch[] = [];
  for (const listing of listings) {
    if (lead.propertyType && listing.propertyType !== lead.propertyType) continue;
    const inArea = sameArea(lead.location, listing.area);
    let price = "";
    let rank = inArea ? 0 : 10;
    if (lead.budgetSgd) {
      if (listing.priceSgd <= lead.budgetSgd) price = "within budget";
      else if (listing.priceSgd <= lead.budgetSgd * 1.1) {
        price = "up to 10% over budget";
        rank += 5;
      } else continue;
    }
    if (lead.location && !inArea) rank += 3;
    const parts = [lead.propertyType ? `${PROPERTY_TYPE_LABEL[listing.propertyType]}` : "", inArea ? `in ${listing.area}` : lead.location ? `not in ${lead.location}` : "", price].filter(Boolean);
    out.push({ listing, why: parts.join(", "), rank });
  }
  return out.sort((a, b) => a.rank - b.rank || a.listing.priceSgd - b.listing.priceSgd).slice(0, limit);
}

// ---------------------------------------------------------------- scoring

export interface ScorePart {
  points: number;
  max: number;
  why: string;
}
export interface ScoreResult {
  score: number;
  band: Band;
  breakdown: { budget: ScorePart; readiness: ScorePart; payment: ScorePart };
}

const TIMELINE_SHARE: Record<Timeline, number> = { NOW: 1, M3: 0.85, M6: 0.6, M12: 0.35, LATER: 0.15 };

function budgetPart(lead: LeadFacts, listings: ListingFacts[], max: number): ScorePart {
  if (!lead.budgetSgd) return { points: 0, max, why: "No budget given yet." };
  const ofType = lead.propertyType ? listings.filter((l) => l.propertyType === lead.propertyType) : listings;
  if (ofType.length === 0) return { points: Math.round(max * 0.5), max, why: "Budget given. You have no listings of this type to compare it with." };
  const inArea = lead.location ? ofType.filter((l) => sameArea(lead.location, l.area)) : [];
  const pool = inArea.length > 0 ? inArea : ofType;
  const where = inArea.length > 0 ? `in ${lead.location}` : lead.location ? "outside the area asked for" : "of this type";
  const share = inArea.length > 0 || !lead.location ? 1 : 0.8;
  if (pool.some((l) => l.priceSgd <= lead.budgetSgd!)) return { points: Math.round(max * share), max, why: `Budget covers at least one of your listings ${where}.` };
  if (pool.some((l) => l.priceSgd <= lead.budgetSgd! * 1.1)) return { points: Math.round(max * 0.6 * share), max, why: `Budget is within 10% of one of your listings ${where}.` };
  return { points: Math.round(max * 0.25), max, why: "Budget is below your listings of this type." };
}

function readinessPart(lead: LeadFacts, max: number): ScorePart {
  const timeline = lead.timeline ? TIMELINE_SHARE[lead.timeline] * 0.8 : 0;
  const purpose = lead.purpose ? 0.2 : 0;
  const why = [lead.timeline ? `Wants to buy: ${TIMELINE_LABEL[lead.timeline].toLowerCase()}.` : "No timeline given yet.", lead.purpose ? `Purpose: ${PURPOSE_LABEL[lead.purpose].toLowerCase()}.` : "No purpose given yet."].join(" ");
  return { points: Math.round(max * (timeline + purpose)), max, why };
}

function paymentPart(lead: LeadFacts, max: number): ScorePart {
  const has = new Set(lead.payment);
  if (has.size === 0) return { points: 0, max, why: "No payment type given yet." };
  const said = PAYMENTS.filter((p) => has.has(p)).map((p) => PAYMENT_LABEL[p]).join(" + ");
  const share = has.has("CASH") ? 1 : has.has("CPF") && has.has("LOAN") ? 0.8 : has.has("CPF") ? 0.7 : 0.6;
  return { points: Math.round(max * share), max, why: `Payment: ${said}.` };
}

export function bandFor(score: number, rules: ScoringRulesValue): Band {
  return score >= rules.hot ? "HOT" : score >= rules.warm ? "WARM" : "COLD";
}

/** A buyer's score out of 100 and how it was reached. Example rules: the user can change the weights. */
export function scoreLead(lead: LeadFacts, listings: ListingFacts[], rules: ScoringRulesValue = DEFAULT_SCORING): ScoreResult {
  const breakdown = { budget: budgetPart(lead, listings, rules.budget), readiness: readinessPart(lead, rules.readiness), payment: paymentPart(lead, rules.payment) };
  const score = Math.max(0, Math.min(100, breakdown.budget.points + breakdown.readiness.points + breakdown.payment.points));
  return { score, band: bandFor(score, rules), breakdown };
}

/** Budget x the user's own rate, for HOT and WARM leads that are still open. Null until a rate is set. */
export function commissionEstimate(leads: Array<{ budgetSgd: number | null; band: string | null; status: string; blocked?: unknown }>, ratePercent: number | null): number | null {
  if (ratePercent === null || ratePercent === undefined) return null;
  // Open leads only: not lost, not closed, and not blocked from contact.
  const counted = leads.filter((l) => (l.band === "HOT" || l.band === "WARM") && l.status !== "LOST" && l.status !== "CLOSED" && !l.blocked && l.budgetSgd);
  return Math.round(counted.reduce((sum, l) => sum + (l.budgetSgd || 0) * (ratePercent / 100), 0));
}

// ---------------------------------------------------------------- PDPA

export interface ContactFlags {
  consent: string;
  optedOut: boolean;
  doNotContact: boolean;
}
/** Why this lead must not be contacted at all, or null. No message, visit message or follow-up is allowed. */
export function contactBlock(lead: ContactFlags): string | null {
  if (lead.doNotContact) return "This lead is marked Do not contact. NEXUS will not draft or approve a message.";
  if (lead.optedOut) return "This lead has opted out. NEXUS will not draft or approve a message.";
  if (lead.consent === "NO") return "This lead did not give consent to be contacted. NEXUS will not draft or approve a message.";
  return null;
}
/** Consent is not on record: the person must tick "I have consent" before any message. */
export function needsConsentTick(lead: ContactFlags): boolean {
  return !contactBlock(lead) && lead.consent !== "YES";
}

// ---------------------------------------------------------------- the 6 questions

export const QUESTION_KEYS = ["budget", "location", "propertyType", "timeline", "purpose", "payment"] as const;
export type QuestionKey = (typeof QUESTION_KEYS)[number];

export const QUESTION_LABEL: Record<QuestionKey, string> = { budget: "Budget (SGD)", location: "Location", propertyType: "Property type", timeline: "Timeline", purpose: "Purpose", payment: "Payment" };

/** Built-in wording, used when no AI is set up or the AI's draft fails the checks. */
export const QUESTION_TEMPLATE: Record<QuestionKey, string> = {
  budget: "Hi {name}, thank you for your enquiry. So I can suggest suitable homes, may I know your budget in SGD?",
  location: "Thanks, {name}. Which area or areas are you looking at?",
  propertyType: "Noted. Which type of property are you looking for: HDB, condo, landed or EC?",
  timeline: "Got it. When are you hoping to buy: within 1 month, 3 months, 6 months, or later?",
  purpose: "Thanks. Is this for your own stay or for investment?",
  payment: "Last question, {name}. How do you plan to pay: cash, CPF, a loan, or a mix?",
};
export const WRAP_UP_TEMPLATE = "Thank you, {name}. I have what I need. I will send you suitable listings and we can arrange a viewing.";
/** A buyer asked about CPF, loans, eligibility or stamp duty: the agent answers that in person. */
export const HOLDING_TEMPLATE = "Thanks for asking, {name}. I will answer that personally so you get the right information.";

export function answered(lead: LeadFacts, key: QuestionKey): boolean {
  switch (key) {
    case "budget":
      return Boolean(lead.budgetSgd);
    case "location":
      return Boolean(lead.location);
    case "propertyType":
      return Boolean(lead.propertyType);
    case "timeline":
      return Boolean(lead.timeline);
    case "purpose":
      return Boolean(lead.purpose);
    case "payment":
      return lead.payment.length > 0;
  }
}
/** The next question to ask, always in the same order. Null when all 6 are answered. */
export function nextQuestion(lead: LeadFacts): QuestionKey | null {
  return QUESTION_KEYS.find((k) => !answered(lead, k)) ?? null;
}
export function questionNumber(key: QuestionKey): number {
  return QUESTION_KEYS.indexOf(key) + 1;
}

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "").replace(/\s{2,}/g, " ").trim();
}

// ---------------------------------------------------------------- reading a buyer's answer

/** "1.2m", "S$1,200,000", "800k", "1.5 mil" as whole dollars. Null when there is no clear amount. */
export function parseBudget(text: string): number | null {
  const t = text.toLowerCase().replace(/,/g, "");
  // Every number in the reply is tried in turn, so "2 kids, budget about 900k" reads 900k.
  for (const m of t.matchAll(/(in |within )?(?:s?\$|sgd)?\s*(\d+(?:\.\d+)?)\s*(million|mil|m|k|thousand)?\b/g)) {
    const digits = m[2];
    const unit = m[3];
    // "in 3m" is a time, and a bare 8-digit Singapore number is a phone, not money.
    if (m[1] && unit === "m") continue;
    if (!unit && /^[3689]\d{7}$/.test(digits)) continue;
    const n = Number(digits);
    const amount = unit === "k" || unit === "thousand" ? n * 1000 : unit ? n * 1_000_000 : n;
    // A bare small number ("3 months") is not a budget.
    if (!Number.isFinite(amount) || amount < 50_000 || amount > 999_999_999) continue;
    return Math.round(amount);
  }
  return null;
}
export function parsePropertyType(text: string): PropertyType | null {
  const t = text.toLowerCase();
  if (/\b(ec|executive condo(minium)?)\b/.test(t)) return "EC";
  if (/\bcondo(minium)?s?\b/.test(t)) return "CONDO";
  if (/\b(landed|terrace|semi[- ]?d(etached)?|bungalow)\b/.test(t)) return "LANDED";
  if (/\b(hdb|bto|resale flat|[345][- ]?room)\b/.test(t)) return "HDB";
  return null;
}
export function parseTimeline(text: string): Timeline | null {
  const t = text.toLowerCase();
  // A bare "now" is not enough ("I am staying in Tampines now").
  if (/\b(asap|right now|buy now|immediately|this month|urgent|1 month|one month)\b/.test(t) || /^\s*now\b/.test(t)) return "NOW";
  const m = t.match(/(\d+)\s*(month|mth|year|yr)/) || t.match(/\b(?:in|within)\s+(\d+)\s*(m)\b/);
  if (m) {
    const months = Number(m[1]) * (/year|yr/.test(m[2]) ? 12 : 1);
    return months <= 1 ? "NOW" : months <= 3 ? "M3" : months <= 6 ? "M6" : months <= 12 ? "M12" : "LATER";
  }
  if (/\b(next year|later|not sure|no rush|just looking)\b/.test(t)) return "LATER";
  return null;
}
export function parsePurpose(text: string): Purpose | null {
  const t = text.toLowerCase();
  if (/\b(invest(ment|ing)?|rent(al| out)?|yield)\b/.test(t)) return "INVESTMENT";
  // "staying in Tampines now" says where the buyer lives today, not why they are buying.
  if (/\b(own stay|ownstay|to live in|live in it|to stay|for stay(ing)?|stay there|my family|our home|own home|own use|for ourselves|for myself)\b/.test(t)) return "OWN_STAY";
  return null;
}
export function parsePayment(text: string): Payment[] {
  const t = text.toLowerCase();
  const out: Payment[] = [];
  if (/\bcash\b/.test(t)) out.push("CASH");
  if (/\bcpf\b/.test(t)) out.push("CPF");
  // "bank" alone is not a loan ("I work at a bank").
  if (/\b(loan|mortgage|financing)\b/.test(t)) out.push("LOAN");
  return out;
}
/** A buyer's reply to one question, as a change to the lead. Empty when the reply does not answer it. */
export function parseAnswer(key: QuestionKey, text: string): Partial<LeadFacts> {
  const t = text.trim();
  switch (key) {
    case "budget": {
      const v = parseBudget(t);
      return v ? { budgetSgd: v } : {};
    }
    case "location": {
      const v = t.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/^(i am |i'm |we are |we're )?(looking (at|in|for)|prefer(ably)?|around|near|in|at)\s+/i, "").replace(/[.!?]+$/, "").trim();
      // "ok thanks" is a polite reply, not a place.
      const filler = /^(ok(ay)?|thanks?|thank you|noted|sure|yes|no|hi|hello|alright|got it|can|will do)([\s,!.]+(ok(ay)?|thanks?|thank you|noted|sure|lah|la))*$/i.test(v);
      return v && !filler && v.length <= MAX_NAME && !/\?/.test(t) ? { location: v } : {};
    }
    case "propertyType": {
      const v = parsePropertyType(t);
      return v ? { propertyType: v } : {};
    }
    case "timeline": {
      const v = parseTimeline(t);
      return v ? { timeline: v } : {};
    }
    case "purpose": {
      const v = parsePurpose(t);
      return v ? { purpose: v } : {};
    }
    case "payment": {
      const v = parsePayment(t);
      return v.length ? { payment: v } : {};
    }
  }
}

/**
 * The buyer is asking about a rule or a price only the agent may answer (CPF, loans, eligibility,
 * stamp duty, valuation, discount). The lead is flagged "Needs your answer" and NEXUS drafts only a
 * holding line: it never states a rule or suggests a price.
 */
export function asksRegulatedQuestion(text: string): boolean {
  const t = text.toLowerCase();
  // These words are only ever about a rule or a price, so they are flagged even without a question.
  if (/\b(ltv|tdsr|msr|absd|bsd|stamp duty|eligib\w*|valuation|interest rate|negotiab\w*|lowest price|best price|how much can i borrow)\b/.test(t)) return true;
  // Mandarin and Malay: CPF, loan, stamp duty, grant, with a question or "can / how much / how".
  if (/公积金|贷款|印花税|津贴|房贷/.test(t) && /[?？吗]|可以|多少|怎么|如何/.test(t)) return true;
  if (/\b(pinjaman|duti setem|geran)\b/.test(t) && /\?|\b(boleh|berapa|bagaimana|macam mana)\b/.test(t)) return true;
  const topic = /\b(cpf|loan|mortgage|grant|cov|discount|down ?payment)\b/.test(t);
  const asking = /\?|\b(can i|could i|am i|how much|how many|how does|how do|how to|what is|what's|do i|will i|is it|are we|want to know|need to know|tell me|explain|advice|advise|wondering|not sure (if|how|whether))\b/.test(t);
  return topic && asking;
}

/**
 * The buyer wants no more messages. The lead is marked opted out straight away. Covers common English,
 * Mandarin, Malay and Tamil wording; it cannot catch every phrase, so the screen also tells the agent
 * to tick "Opted out" when a buyer asks to stop in any words.
 */
export function asksToOptOut(text: string): boolean {
  const t = text.toLowerCase();
  // "stop" as the whole message, or stop + messaging. Not "bus stop".
  if (/^\s*(pl(ea)?se?\s+)?stop[\s.!]*$/.test(t) || /\bstop\s+(messag|msg|contact|call|text|send|whatsapp|spam)\w*/.test(t) || /\b(pl(ea)?se?|pls)\s+stop\b/.test(t)) return true;
  // "not interested in HDB, only condo" is a preference, not an opt-out.
  if (/\bnot interested\b(?!\s+in\b)/.test(t)) return true;
  if (/\b(unsubscribe|opt[- ]?out|remove me|leave me alone|no more (messages?|msgs?|texts?|calls?|whatsapp))\b/.test(t)) return true;
  if (/\b(do not|don'?t|dont)\s+(contact|message|msg|text|call|whatsapp|disturb)\b/.test(t)) return true;
  if (/不要再发|别再发|不要再联系|不要联系|请停止|退订|不要打扰/.test(t)) return true;
  if (/\b(berhenti|jangan (hubungi|mesej|hantar|ganggu))\b/.test(t)) return true;
  if (/நிறுத்து|தொடர்பு கொள்ள வேண்டாம்|செய்தி அனுப்ப வேண்டாம்/.test(t)) return true;
  return false;
}

// ---------------------------------------------------------------- visit and follow-up messages

export const VISIT_TEMPLATE = {
  VISIT_CONFIRM: "Hi {name}, your viewing of {property} is confirmed for {when}. {agent} will meet you there. Please let me know if the time changes.",
  VISIT_REMINDER: "Hi {name}, a reminder of your viewing of {property} on {when}. See you there.",
  VISIT_FEEDBACK: "Hi {name}, thank you for viewing {property}. What did you think of it? I am happy to answer any questions.",
} as const;
export type VisitMessageKind = keyof typeof VISIT_TEMPLATE;

export const FOLLOW_UP_TEMPLATE: Record<number, string> = {
  0: "Hi {name}, thank you for your enquiry. I am {agent}. Let me know a good time to chat about what you are looking for.",
  1: "Hi {name}, just checking you received my earlier message. Happy to help whenever you are ready.",
  3: "Hi {name}, would you like me to send you some homes that may suit you?",
  7: "Hi {name}, are you still looking for a home? If your plans have changed, just let me know.",
  14: "Hi {name}, this is my last follow-up for now. If you would like help later, message me any time.",
};

export function followUpDates(startDay: string): Array<{ dayOffset: number; dueOn: string }> {
  return FOLLOW_UP_DAYS.map((dayOffset) => ({ dayOffset, dueOn: addDays(startDay, dayOffset) }));
}

// ---------------------------------------------------------------- export

const csvCell = (value: unknown): string => {
  let text = String(value ?? "");
  // A cell that starts with = + - @ could run as a formula in a spreadsheet.
  // A plain phone number (+ and digits only) is safe and stays readable.
  if (/^[=+\-@\t\r]/.test(text) && !/^\+\d{8,15}$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- Business Systems summary

export const REA_SYSTEM_KEYS = ["marketing", "sales", "product", "operations", "finance", "hr", "it", "legal"] as const;
export type ReaSystemKey = (typeof REA_SYSTEM_KEYS)[number];
export const REA_SYSTEM_NAME: Record<ReaSystemKey, string> = { marketing: "Marketing", sales: "Sales", product: "Product & Service", operations: "Operations", finance: "Finance", hr: "HR", it: "IT", legal: "Legal & Compliance" };

/** The 6 tools of the n8n path. Inside NEXUS, WhatsApp and Calendar are demo mode. */
export const TOOL_STACK = [
  { key: "claude", name: "Claude", role: "Writes the messages and reads the answers", inNexus: "Your AI service from AI Setup writes the drafts" },
  { key: "n8n", name: "n8n", role: "Runs the two workflows", inNexus: "Not connected. n8n is a separate tool. Export the workflow files and import them there" },
  { key: "whatsapp", name: "WhatsApp Cloud API", role: "Receives and sends WhatsApp messages", inNexus: "Demo mode. NEXUS does not send; you press send in WhatsApp" },
  { key: "sheets", name: "Google Sheets / CRM", role: "Keeps the lead list", inNexus: "Leads are kept in NEXUS. Export leads (CSV) opens in Sheets" },
  { key: "calendar", name: "Google Calendar", role: "Holds the site visits", inNexus: "Demo mode. Visits are kept in NEXUS and not synced" },
  { key: "stt", name: "Speech-to-text", role: "Turns voice notes into text", inNexus: "Not in NEXUS. A step in Workflow 1" },
] as const;

export interface ReaCounts {
  leads: number;
  hot: number;
  warm: number;
  cold: number;
  unscored: number;
  visitsThisWeek: number;
  visitsBooked: number;
  followUpsDue: number;
  awaitingApproval: number;
  listings: number;
  leadsWithMatches: number;
  commission: number | null;
  commissionRate: number | null;
  consentYes: number;
  consentMissing: number;
  optedOut: number;
  doNotContact: number;
  needsAnswer: number;
  agents: Array<{ name: string; visits: number; followUps: number }>;
}

/** One plain line per Business Systems part, counted from real rows. */
export function systemLines(c: ReaCounts): Record<ReaSystemKey, string[]> {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  return {
    marketing: ["6 qualifying questions and 5 follow-up templates ready", `${n(c.awaitingApproval, "message", "messages")} waiting for your approval`],
    sales: [`${n(c.leads, "lead", "leads")}: ${c.hot} HOT, ${c.warm} WARM, ${c.cold} COLD`, `${n(c.visitsBooked, "site visit", "site visits")} booked`],
    product: [`${n(c.listings, "listing", "listings")} of your own`, `${n(c.leadsWithMatches, "buyer", "buyers")} matched to a listing`],
    operations: ["2 workflow files ready to export (for n8n, advanced)", `${n(c.visitsThisWeek, "visit", "visits")} this week, ${n(c.followUpsDue, "follow-up", "follow-ups")} due today`],
    finance: [c.commission === null ? "Set your commission rate to see an estimate" : `Estimated commission ${sgd(c.commission)} if every HOT and WARM lead closes (your rate: ${c.commissionRate}%)`],
    hr: c.agents.length ? c.agents.slice(0, 4).map((a) => `${a.name}: ${n(a.visits, "visit", "visits")}, ${n(a.followUps, "follow-up", "follow-ups")} due`) : ["No visits or follow-ups assigned yet"],
    it: ["6 tools in this system", "WhatsApp and Calendar are demo mode in NEXUS"],
    legal: [`Consent on record for ${c.consentYes} of ${c.leads}`, `${c.optedOut} opted out, ${c.doNotContact} do not contact`],
  };
}
