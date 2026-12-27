import { z } from "zod";
import { legalClaims } from "../nexusbot/agents/sg-helper-lines";

/**
 * Business Systems: pure rules, no server imports, so the page, the API and the tests share them.
 * The 8 parts of a small business, their standard text, the flowchart, the fixed numbers (KPIs)
 * and "Try it" targets, the PDPA starter list and the 4 setup questions.
 *
 * The numbers and Try it targets are fixed in code. The AI may only redraft the text fields, and a
 * redraft that fails the checks below falls back to the standard text for that part.
 *   npm run test:business-systems
 */

export const SYSTEM_KEYS = ["marketing", "sales", "product", "operations", "finance", "hr", "it", "legal"] as const;
export type SystemKey = (typeof SYSTEM_KEYS)[number];
/** The main flow, left to right. HR, IT and Legal support every part. */
export const MAIN_FLOW: SystemKey[] = ["marketing", "sales", "product", "operations", "finance"];
export const SUPPORT_SYSTEMS: SystemKey[] = ["hr", "it", "legal"];

export const MAX_PURPOSE = 120;
export const MAX_LINK_TEXT = 60;
export const MAX_LINKS = 4;
export const MAX_OWNER = 60;
export const MAX_ROUTINE = 6;
export const MAX_ROUTINE_TEXT = 80;
/** CommandDock reads at most 300 characters from ?ask=. */
export const MAX_STARTER = 300;
export const PDPA_PERIOD = "ONCE";

export interface SystemLink {
  /** The other part: where it comes from (inputs) or where it goes (outputs). */
  system: SystemKey;
  text: string;
}
export interface RoutineItem {
  id: string;
  text: string;
}
/** The text a user (or the AI) can change. */
export interface SystemText {
  purpose: string;
  inputs: SystemLink[];
  outputs: SystemLink[];
  ownerRole: string;
  routine: RoutineItem[];
}

export type TryItKind = "page" | "ask";
export interface TryIt {
  id: string;
  label: string;
  kind: TryItKind;
  /** For "page": the workspace page, e.g. "approvals" or "second-brain?tab=reels#reels-library". */
  page?: string;
  /** For "ask": the request typed into the chat (not sent). */
  starter?: string;
  /** For "ask": the helper the router sends the starter to. */
  agentKey?: string;
  /** The helper's name, for "{Helper} isn't in your workforce yet". */
  agentName?: string;
  primary?: boolean;
}

export type KpiId =
  | "marketing.reelsPosted"
  | "marketing.reelsMissed"
  | "marketing.reelDaysLeft"
  | "sales.quotes"
  | "sales.followUps"
  | "sales.quotesWon"
  | "product.replies"
  | "product.packsOn"
  | "product.packJobs"
  | "operations.approvalsWaiting"
  | "operations.approvedThisWeek"
  | "operations.timeSaved"
  | "finance.owed"
  | "finance.overdue"
  | "finance.paidMonth"
  | "hr.drafts"
  | "hr.people"
  | "hr.openRoles"
  | "it.working"
  | "it.needYou"
  | "it.lastBackup"
  | "legal.drafts"
  | "legal.pdpaOpen"
  | "legal.renewals";

export interface SystemDef {
  key: SystemKey;
  name: string;
  /** The plain line under the name, e.g. "Your people". */
  plain: string;
  /** lucide icon name, mapped on the page. */
  icon: string;
  support: boolean;
  defaults: SystemText;
  tryIts: TryIt[];
  kpis: [KpiId, KpiId, KpiId];
  /** A short line under the Try it buttons. */
  footer: string;
}

const DRAFTS_ONLY = "NEXUS only drafts. You check it and send it yourself.";

/** Starters typed into the chat by a Try it button. Each stays under MAX_STARTER. */
export const STARTERS = {
  post: "Write a post for [Instagram / Facebook / LinkedIn] about [what is new this week]",
  quote: "Write a quote for [client name]. Work: [what you will do]. My prices: [item] $[price].",
  followUp: "Write a follow-up email to [client name] about the quote I sent on [date]",
  reply: "Help me reply to this customer message: [paste the message]",
  unpaid: "Who has not paid me yet?",
  jobPost: "Write a job post for a [role]. Hours: [hours]. Pay: $[pay]. Where: [area].",
  offerLetter: "Write an offer letter for [name] as [role], starting [date], pay $[pay] a month.",
  leavePolicy: "Draft a simple leave policy for my [number]-person business.",
  contract: "Check this contract before I sign. I am the [customer / supplier]. Contract: [paste the text]",
  pdpaNotice: "Draft a data protection notice for my [website / sign-up form]. I collect: [names, phone numbers, emails].",
} as const;

const link = (system: SystemKey, text: string): SystemLink => ({ system, text });
const items = (prefix: string, texts: string[]): RoutineItem[] => texts.map((text, i) => ({ id: `${prefix}${i + 1}`, text }));

export const SYSTEMS: readonly SystemDef[] = [
  {
    key: "marketing",
    name: "Marketing",
    plain: "Getting known",
    icon: "Megaphone",
    support: false,
    defaults: {
      purpose: "Get people to know and trust you.",
      inputs: [link("finance", "budget")],
      outputs: [link("sales", "enquiries and leads")],
      ownerRole: "You",
      routine: items("m", ["Post 3 reels or posts", "Reply to comments and messages", "Check you have reels ready for next week"]),
    },
    tryIts: [
      { id: "post", label: "Try it: write a post", kind: "ask", starter: STARTERS.post, agentKey: "post_writer", agentName: "Social Post Writer", primary: true },
      { id: "reels", label: "Open Reels library", kind: "page", page: "second-brain?tab=reels#reels-library" },
    ],
    kpis: ["marketing.reelsPosted", "marketing.reelsMissed", "marketing.reelDaysLeft"],
    footer: DRAFTS_ONLY,
  },
  {
    key: "sales",
    name: "Sales",
    plain: "Winning jobs",
    icon: "Handshake",
    support: false,
    defaults: {
      purpose: "Turn enquiries into paid jobs.",
      inputs: [link("marketing", "enquiries and leads")],
      outputs: [link("product", "won jobs"), link("finance", "prices agreed")],
      ownerRole: "You",
      routine: items("s", ["Follow up every quote older than 3 days", "Reply to every new enquiry the same day", "Note why you lost any job"]),
    },
    tryIts: [
      { id: "quote", label: "Try it: write a quote", kind: "ask", starter: STARTERS.quote, agentKey: "quote_proposal_writer", agentName: "Quote and Proposal Writer", primary: true },
      { id: "followUp", label: "Write a follow-up email", kind: "ask", starter: STARTERS.followUp, agentKey: "email_writer", agentName: "Email Writer" },
    ],
    kpis: ["sales.quotes", "sales.followUps", "sales.quotesWon"],
    footer: DRAFTS_ONLY,
  },
  {
    key: "product",
    name: "Product & Service",
    plain: "Doing the work",
    icon: "Wrench",
    support: false,
    defaults: {
      purpose: "Deliver what you sold, well.",
      inputs: [link("sales", "won jobs"), link("finance", "costs and prices")],
      outputs: [link("operations", "jobs to deliver")],
      ownerRole: "You",
      routine: items("p", ["Check every job this week is booked", "Ask one happy customer for a review", "Fix one thing a customer complained about"]),
    },
    tryIts: [
      { id: "packs", label: "Open my trade pack", kind: "page", page: "packs", primary: true },
      { id: "reply", label: "Reply to a customer", kind: "ask", starter: STARTERS.reply, agentKey: "customer_reply_helper", agentName: "Customer Reply Helper" },
    ],
    kpis: ["product.replies", "product.packsOn", "product.packJobs"],
    footer: DRAFTS_ONLY,
  },
  {
    key: "operations",
    name: "Operations",
    plain: "Running the day",
    icon: "ListChecks",
    support: false,
    defaults: {
      purpose: "Keep the day-to-day running smoothly.",
      inputs: [link("product", "jobs to deliver")],
      outputs: [link("finance", "finished jobs")],
      ownerRole: "You",
      routine: items("o", ["Clear everything in Approvals", "Plan next week's jobs", "Restock anything running low"]),
    },
    tryIts: [
      { id: "approvals", label: "Open Approvals", kind: "page", page: "approvals", primary: true },
      { id: "today", label: "Open Today", kind: "page", page: "today" },
    ],
    kpis: ["operations.approvalsWaiting", "operations.approvedThisWeek", "operations.timeSaved"],
    footer: "Approvals is where NEXUS waits for your OK before it does anything.",
  },
  {
    key: "finance",
    name: "Finance",
    plain: "Money in and out",
    icon: "Wallet",
    support: false,
    defaults: {
      purpose: "Know what comes in, what goes out, and who owes you.",
      inputs: [link("operations", "finished jobs")],
      outputs: [link("marketing", "budget"), link("product", "costs and prices")],
      ownerRole: "You",
      routine: items("f", ["Chase overdue invoices with Money Chaser", "Send invoices for every finished job", "Check your bank against paid invoices"]),
    },
    tryIts: [
      { id: "chase", label: "Try it: chase who owes me", kind: "page", page: "today", primary: true },
      { id: "invoices", label: "Open Invoices", kind: "page", page: "invoices" },
      { id: "unpaid", label: "Ask who has not paid", kind: "ask", starter: STARTERS.unpaid, agentKey: "finance", agentName: "Finance Specialist" },
    ],
    kpis: ["finance.owed", "finance.overdue", "finance.paidMonth"],
    footer: "Money Chaser is on Today. It writes reminder drafts; you send them.",
  },
  {
    key: "hr",
    name: "HR",
    plain: "Your people",
    icon: "Users",
    support: true,
    defaults: {
      purpose: "Find, pay and look after the people who work with you.",
      inputs: [],
      outputs: [],
      ownerRole: "You",
      routine: items("h", ["Check everyone's leave and hours", "Give one person thanks or feedback", "Update your job post if you're hiring"]),
    },
    tryIts: [
      { id: "jobPost", label: "Try it: draft a job post", kind: "ask", starter: STARTERS.jobPost, agentKey: "hr_helper", agentName: "HR Helper", primary: true },
      { id: "offerLetter", label: "Write an offer letter", kind: "ask", starter: STARTERS.offerLetter, agentKey: "hr_helper", agentName: "HR Helper" },
      { id: "leavePolicy", label: "Draft a leave policy", kind: "ask", starter: STARTERS.leavePolicy, agentKey: "hr_helper", agentName: "HR Helper" },
    ],
    kpis: ["hr.drafts", "hr.people", "hr.openRoles"],
    footer: "A draft for you to check. Not legal or HR advice. For the rules, see mom.gov.sg.",
  },
  {
    key: "it",
    name: "IT",
    plain: "Computers and apps",
    icon: "Laptop",
    support: true,
    defaults: {
      purpose: "Keep your apps, logins and files working and safe.",
      inputs: [],
      outputs: [],
      ownerRole: "You",
      routine: items("i", ["Check Integrations for problems", "Back up your important files", "Remove access for anyone who left"]),
    },
    tryIts: [{ id: "connections", label: "Open Integrations", kind: "page", page: "connections", primary: true }],
    kpis: ["it.working", "it.needYou", "it.lastBackup"],
    footer: "NEXUS does not back up your files. Keep your own copy.",
  },
  {
    key: "legal",
    name: "Legal & Compliance",
    plain: "Rules and contracts",
    icon: "Scale",
    support: true,
    defaults: {
      purpose: "Stay on the right side of contracts and the law.",
      inputs: [],
      outputs: [],
      ownerRole: "You",
      routine: items("l", ["Check contracts or renewals due this month", "Check customer data is kept safe (PDPA)", "Note anything due to ACRA or IRAS"]),
    },
    tryIts: [
      { id: "contract", label: "Try it: check a contract", kind: "ask", starter: STARTERS.contract, agentKey: "legal_helper", agentName: "Legal and PDPA Helper", primary: true },
      { id: "pdpaNotice", label: "Draft a PDPA notice", kind: "ask", starter: STARTERS.pdpaNotice, agentKey: "legal_helper", agentName: "Legal and PDPA Helper" },
    ],
    kpis: ["legal.drafts", "legal.pdpaOpen", "legal.renewals"],
    footer: "A draft to help you think. Not legal advice. For PDPA, see pdpc.gov.sg.",
  },
];

export function systemDef(key: string): SystemDef | undefined {
  return SYSTEMS.find((s) => s.key === key);
}
export function isSystemKey(key: unknown): key is SystemKey {
  return typeof key === "string" && (SYSTEM_KEYS as readonly string[]).includes(key);
}

/** The numbers: label (always with its time window) and the plain source line. */
export const KPI_LABELS: Record<KpiId, string> = {
  "marketing.reelsPosted": "Reels posted this week",
  "marketing.reelsMissed": "Reels missed or failed this week",
  "marketing.reelDaysLeft": "Days of reels left",
  "sales.quotes": "Quotes written this week",
  "sales.followUps": "Follow-up emails written this week",
  "sales.quotesWon": "Quotes won",
  "product.replies": "Customer replies written this week",
  "product.packsOn": "Trade packs switched on now",
  "product.packJobs": "Jobs done from a trade pack",
  "operations.approvalsWaiting": "Waiting for your approval now",
  "operations.approvedThisWeek": "Done after you pressed Approve, this week",
  "operations.timeSaved": "Time saved last week",
  "finance.owed": "Money owed to you now",
  "finance.overdue": "Overdue invoices now",
  "finance.paidMonth": "Paid this month",
  "hr.drafts": "HR drafts written this week",
  "hr.people": "People in this workspace now",
  "hr.openRoles": "Open roles",
  "it.working": "Connections working now",
  "it.needYou": "Connections that need you now",
  "it.lastBackup": "Last backup",
  "legal.drafts": "Legal helper checks and drafts this week",
  "legal.pdpaOpen": "PDPA list items still open",
  "legal.renewals": "Renewals due in 30 days",
};

/** A number above 0 here marks its card and flowchart box "Needs you". */
export const NEEDS_YOU_KPIS: Partial<Record<SystemKey, KpiId>> = {
  marketing: "marketing.reelsMissed",
  operations: "operations.approvalsWaiting",
  finance: "finance.overdue",
  it: "it.needYou",
};

export type KpiState = "live" | "not_connected" | "not_tracked" | "unavailable";
export interface KpiView {
  id: KpiId;
  label: string;
  state: KpiState;
  /** The number as shown ("S$4,820", "3", "about 2 hours"). Only for "live". */
  value?: string;
  /** The raw count, for "Needs you" and the tests. */
  count?: number;
  /** Words shown instead of a number for the other states. */
  text?: string;
  /** The small source line under the number. */
  note?: string;
  /** Optional link, e.g. "Connect Instagram". */
  link?: { label: string; page: string };
  estimate?: boolean;
  hint?: string;
}

export const NOT_TRACKED_TEXT = "Not tracked yet";
export const UNAVAILABLE_TEXT = "Couldn't read this right now";

export function notTracked(id: KpiId, note = "NEXUS doesn't record this yet."): KpiView {
  return { id, label: KPI_LABELS[id], state: "not_tracked", text: NOT_TRACKED_TEXT, note };
}

/** The flowchart: the main row, the two Finance return lines and the caption sentences. */
export const FLOW_EDGES: Array<{ from: SystemKey; to: SystemKey; label: string; back?: boolean }> = [
  { from: "marketing", to: "sales", label: "leads" },
  { from: "sales", to: "product", label: "won jobs" },
  { from: "product", to: "operations", label: "jobs" },
  { from: "operations", to: "finance", label: "finished jobs" },
  { from: "finance", to: "marketing", label: "budget", back: true },
  { from: "finance", to: "product", label: "costs and prices", back: true },
];

export const FLOW_CAPTION_DEFAULT = "Tap a part to open it below.";
export const FLOW_CAPTIONS: Record<SystemKey, string> = {
  marketing: "Marketing gets a budget from Finance and hands enquiries and leads to Sales.",
  sales: "Sales gets leads from Marketing and hands won jobs to Product & Service.",
  product: "Product & Service gets won jobs from Sales and prices from Finance, and hands jobs to Operations.",
  operations: "Operations gets jobs from Product & Service and hands finished jobs to Finance.",
  finance: "Finance gets finished jobs from Operations and sends budget to Marketing and prices to Product & Service.",
  hr: "HR supports every part of the business.",
  it: "IT supports every part of the business.",
  legal: "Legal & Compliance supports every part of the business.",
};
/** The same flow as words, for screen readers. */
export const FLOW_TEXT = [
  "Marketing hands enquiries and leads to Sales.",
  "Sales hands won jobs to Product & Service.",
  "Product & Service hands jobs to Operations.",
  "Operations hands finished jobs to Finance.",
  "Finance sends budget back to Marketing and prices back to Product & Service.",
  "HR, IT and Legal & Compliance support every part.",
];

/**
 * PDPA starter list on the Legal card, ticked once (not weekly). Release gate: Durga checks every
 * line against pdpc.gov.sg before release; a line she cannot match to a PDPC page is removed.
 */
export const PDPA_ITEMS: RoutineItem[] = [
  { id: "pdpa1", text: "Name one person who looks after personal data in your business (PDPC calls this a Data Protection Officer)." },
  { id: "pdpa2", text: "Write down what personal data you collect (names, phone numbers, emails, addresses) and why." },
  { id: "pdpa3", text: "Tell customers why you collect their data, for example with a data protection notice." },
  { id: "pdpa4", text: "Keep customer data only as long as you need it." },
  { id: "pdpa5", text: "Protect it: passwords on your PC and phone, and do not share customer lists in group chats." },
  { id: "pdpa6", text: "Know what you would do if customer data leaked. Check pdpc.gov.sg for when you must report it." },
];
export const PDPA_LEARN_MORE = "Learn more at pdpc.gov.sg";

// ---------- Setup (the 4 questions) ----------

export const TRADE_OPTIONS = [
  "Insurance agent",
  "Car dealer",
  "Interior designer",
  "Barber or salon",
  "Car workshop",
  "Property agent",
  "Site safety",
  "Something else",
] as const;
export const TEAM_OPTIONS = ["Just me", "2 to 5 people", "6 to 20 people", "More than 20"] as const;
export const CHANNEL_OPTIONS = [
  "Instagram",
  "Facebook",
  "TikTok",
  "WhatsApp",
  "Google",
  "My website",
  "Word of mouth",
  "Walk-in",
  "Property or car portals",
  "Other",
] as const;
/** Question 4: one option per system, in flow order. The picks become "Start here". */
export const TIME_SINK_OPTIONS: Array<{ label: string; system: SystemKey }> = [
  { label: "Getting new customers", system: "marketing" },
  { label: "Following up quotes", system: "sales" },
  { label: "Doing the work itself", system: "product" },
  { label: "Admin and planning", system: "operations" },
  { label: "Chasing payments", system: "finance" },
  { label: "Staff and hiring", system: "hr" },
  { label: "Computers and apps", system: "it" },
  { label: "Contracts and rules", system: "legal" },
];
export const MAX_TIME_SINKS = 2;

export const SetupAnswers = z.object({
  trade: z.enum(TRADE_OPTIONS),
  sells: z.string().trim().max(200).default(""),
  team: z.enum(TEAM_OPTIONS),
  channels: z.array(z.enum(CHANNEL_OPTIONS)).max(CHANNEL_OPTIONS.length).default([]),
  timeSinks: z
    .array(z.enum(TIME_SINK_OPTIONS.map((o) => o.label) as [string, ...string[]]))
    .max(MAX_TIME_SINKS, "Pick up to 2.")
    .default([]),
});
export type SetupAnswersValue = z.infer<typeof SetupAnswers>;

/** "Start here" cards from question 4, at most 2. */
export function startHereSystems(timeSinks: readonly string[] | undefined): SystemKey[] {
  const out: SystemKey[] = [];
  for (const label of timeSinks || []) {
    const opt = TIME_SINK_OPTIONS.find((o) => o.label === label);
    if (opt && !out.includes(opt.system)) out.push(opt.system);
  }
  return out.slice(0, MAX_TIME_SINKS);
}

/** Who looks after each part, from question 2. Always the user's choice in the end. */
export function ownerRoleFor(team: string | undefined): string {
  if (!team || team === "Just me") return "You";
  if (team === "2 to 5 people") return "You, with one helper";
  return "You, or a team lead (you decide)";
}

// ---------- Checking text ----------

const linkSchema = z.object({ system: z.enum(SYSTEM_KEYS), text: z.string().trim().min(1).max(MAX_LINK_TEXT) });
const routineSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9]{0,11}$/),
  text: z.string().trim().min(1, "A checklist item can't be empty.").max(MAX_ROUTINE_TEXT, `Keep each checklist item under ${MAX_ROUTINE_TEXT} characters.`),
});
export const SystemTextSchema = z.object({
  purpose: z.string().trim().min(1, "Say what this part is for.").max(MAX_PURPOSE, `Keep "What it's for" under ${MAX_PURPOSE} characters.`),
  inputs: z.array(linkSchema).max(MAX_LINKS),
  outputs: z.array(linkSchema).max(MAX_LINKS),
  ownerRole: z.string().trim().min(1, "Say who looks after it.").max(MAX_OWNER),
  routine: z.array(routineSchema).max(MAX_ROUTINE, `Up to ${MAX_ROUTINE} checklist items.`),
});

/** Checks and cleans a user's edit. Throws a ZodError with a plain message. */
export function parseSystemText(input: unknown): SystemText {
  const text = SystemTextSchema.parse(input);
  const ids = new Set<string>();
  for (const item of text.routine) {
    if (ids.has(item.id)) throw new z.ZodError([{ code: "custom", path: ["routine"], message: "Two checklist items have the same id." }]);
    ids.add(item.id);
  }
  return text;
}

/** Words an AI draft must not use anywhere: legal promises and advice. */
const BANNED_ANYWHERE = /\b(entitled|guarantee[ds]?|legal advice|hr advice|compliant|compliance with|required by law|by law|the law says|mom[- ]approved|cpf rates?|section \d+|act \d{4})\b/i;
/** Why a drafted text is not allowed, or null when it is fine. */
export function bannedReason(key: SystemKey, text: string): string | null {
  if (BANNED_ANYWHERE.test(text)) return "states a rule or a promise";
  // HR and Legal text must also not state the law, or numbers of days, rates, fines or money
  // ("14 days", "seven days", "44 hrs", "17%", "$1m", "1.5 times"). Same check as the two helpers'.
  if ((key === "hr" || key === "legal") && legalClaims(text).length > 0) return "states a law, a number of days, a rate or an amount";
  return null;
}

/**
 * One drafted part from the AI, checked. Anything that is not valid, too long or uses banned words
 * gives back null, and that part uses the standard text. Ids follow the standard scheme
 * (m1, m2, ...) so a redraft keeps this week's ticks on the same lines.
 */
export function checkDraftedSystem(key: SystemKey, raw: unknown, ownerRole: string): SystemText | null {
  const def = systemDef(key);
  if (!def || !raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const prefix = def.defaults.routine[0]?.id.replace(/\d+$/, "") || key[0];
  const routineRaw = Array.isArray(r.routine) ? r.routine : [];
  if (routineRaw.length < 3 || routineRaw.length > 5) return null;
  const candidate = {
    purpose: r.purpose,
    // The AI never chooses which part feeds which: the links stay as in the standard version.
    inputs: def.defaults.inputs,
    outputs: def.defaults.outputs,
    ownerRole,
    routine: routineRaw.map((t, i) => ({ id: `${prefix}${i + 1}`, text: typeof t === "string" ? t : (t as { text?: unknown })?.text })),
  };
  const parsed = SystemTextSchema.safeParse(candidate);
  if (!parsed.success) return null;
  const all = [parsed.data.purpose, ...parsed.data.routine.map((i) => i.text)].join("\n");
  if (bannedReason(key, all)) return null;
  return parsed.data;
}

export function defaultText(key: SystemKey, ownerRole = "You"): SystemText {
  const def = systemDef(key)!;
  return { ...def.defaults, ownerRole, inputs: [...def.defaults.inputs], outputs: [...def.defaults.outputs], routine: def.defaults.routine.map((i) => ({ ...i })) };
}

/** Every starter a Try it button types, for the 300-character check. */
export function allStarters(): string[] {
  return SYSTEMS.flatMap((s) => s.tryIts.filter((t) => t.kind === "ask").map((t) => t.starter || ""));
}

/** "/app/w/{id}?ask=..." for a chat Try it, or the page link. */
export function tryItHref(workspaceId: string, t: TryIt): string {
  if (t.kind === "ask") return `/app/w/${workspaceId}?ask=${encodeURIComponent(t.starter || "")}`;
  return `/app/w/${workspaceId}/${t.page || ""}`;
}

// ---------- Monday brief ----------

export interface RoutinePart {
  name: string;
  total: number;
  done: number;
  /** One of the user's "Start here" parts (from "What takes most of your time"). */
  startHere?: boolean;
}

/**
 * The Monday brief part: last week's ticks, as counts and part names only (no item text: this text
 * also goes to Telegram). Up to 3 parts with nothing ticked are named, "Start here" parts first.
 * Set up this week (`firstWeek`): there is no last week to count, so it says where to start instead.
 */
export function routinesBrief(parts: RoutinePart[], opts: { firstWeek?: boolean } = {}): { state: "ok" | "empty"; items: string[]; note?: string; count?: number } {
  const total = parts.reduce((s, p) => s + p.total, 0);
  const done = parts.reduce((s, p) => s + p.done, 0);
  if (total === 0) return { state: "empty", items: [], note: "No checklist items. Add some on the Business Systems page." };
  const byStartHere = [...parts.filter((p) => p.startHere), ...parts.filter((p) => !p.startHere)];
  if (opts.firstWeek) {
    const start = byStartHere.filter((p) => p.total > 0 && p.startHere).slice(0, 2).map((p) => p.name);
    return {
      state: "ok",
      items: [`Your first weekly checklist starts this week: ${total} routine items.`, ...(start.length ? [`Start here: ${start.join(" and ")}.`] : [])],
      note: "Tick them on the Business Systems page.",
    };
  }
  if (done >= total) return { state: "ok", items: ["Last week you ticked every routine item."] };
  const idle = byStartHere.filter((p) => p.total > 0 && p.done === 0).slice(0, 3);
  return {
    state: "ok",
    items: [`Last week you ticked ${done} of ${total} routine items.`, ...idle.map((p) => `${p.name}: 0 of ${p.total} done last week.`)],
    note: "Tick them on the Business Systems page.",
  };
}
