import { prisma } from "../../prisma";
import { isQuestion, lookupFlat, money, watchFlat, type FlatValue } from "./watch";

/**
 * "Sell my flat": the HDB resale journey for an owner selling without an agent (an agent is
 * optional). HDB runs every official step on the HDB Flat Portal behind Singpass, so NEXUS
 * does not click anything there: it keeps the stages, the two hard deadlines (Option to
 * Purchase: 21 days to exercise; resale application: within 7 days of exercise), the
 * checklists with the official links, and drafts the listing text. Money is explained, never
 * touched. Facts below follow HDB/CEA guidance as read on 9 Nov 2026; the links are the source.
 */

export const STAGES = ["PREPARE", "LIST", "OFFER", "PAPERWORK", "COMPLETE", "CLOSED"] as const;
export type SaleStage = (typeof STAGES)[number];

const DAY = 24 * 3600 * 1000;
const OTP_DAYS = 21;
const RESALE_APP_DAYS = 7;
const INTENT_WAIT_DAYS = 7;
const INTENT_VALID_DAYS = 365;

export const LINKS = {
  hdbSelling: "https://www.hdb.gov.sg/residential/selling-a-flat",
  hdbPortal: "https://homes.hdb.gov.sg/home/landing",
  hdbListing: "https://homes.hdb.gov.sg/home/finding-a-flat",
  ceaSelling: "https://cea.gov.sg/consumers/transacting-on-your-own/selling-an-hdb-flat",
  ceaRegister: "https://www.cea.gov.sg/aceas/public-register/sales/1",
  flatWorth: "https://nexusaios.space/flat-worth",
};

export type SaleEvent =
  | "asking"
  | "intent_registered"
  | "listed"
  | "offer"
  | "otp_exercised"
  | "otp_lapsed"
  | "application_submitted"
  | "hdb_accepted"
  | "completion_date"
  | "completed"
  | "cancelled"
  | "note";

export interface SaleEventInput {
  date?: string | null; // YYYY-MM-DD, default today
  amount?: number | null; // offer / final price / asking price
  optionFee?: number | null;
  where?: string | null; // HDB_PORTAL | AGENT | OTHER
  agentName?: string | null;
  agentRegNo?: string | null;
  text?: string | null; // note
}

type SaleRow = NonNullable<Awaited<ReturnType<typeof prisma.flatSale.findFirst>>>;

const dateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const parseDate = (value: string | null | undefined, fallback: Date): Date => {
  if (!value) return fallback;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) ? d : fallback;
};
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const daysUntil = (d: Date, now: Date) => Math.ceil((d.getTime() - now.getTime()) / DAY);

/** The user's open journey (one at a time per workspace). */
export async function activeSale(workspaceId: string) {
  return prisma.flatSale.findFirst({ where: { workspaceId, stage: { notIn: ["CLOSED"] } }, orderBy: { createdAt: "desc" } });
}

/** Starts the journey from a flat description: valuation first, then the flat is watched too. */
export async function startSale(workspaceId: string, userId: string, text: string) {
  const open = await activeSale(workspaceId);
  if (open) throw new Error(`You already have a sale in progress (${open.label}). Finish or cancel it first.`);
  const { value } = await watchFlat(workspaceId, userId, text);
  const range = value.sale.range;
  const sale = await prisma.flatSale.create({
    data: {
      workspaceId,
      userId,
      query: text.trim().slice(0, 300),
      label: value.label,
      town: value.parsed.town,
      flatType: value.parsed.flatType,
      street: value.parsed.street,
      block: value.parsed.block,
      askingLow: range?.p25 ?? null,
      askingHigh: range?.p75 ?? null,
      askingPrice: range?.median ?? null,
    },
  });
  return { sale, value };
}

/** Applies one event and moves the stage; returns the updated row. */
export async function updateSale(workspaceId: string, event: SaleEvent, input: SaleEventInput = {}, now = new Date()) {
  const sale = await activeSale(workspaceId);
  if (!sale) throw new Error("No sale in progress. Start one with: sell my flat at <block and street>.");
  const at = parseDate(input.date, now);
  const notes: Array<{ at: string; text: string }> = JSON.parse(sale.notesJson || "[]");
  const note = (text: string) => notes.push({ at: dateOnly(at)!, text });
  const data: Record<string, unknown> = {};
  switch (event) {
    case "asking": {
      if (!input.amount || input.amount < 50000) throw new Error("Give the asking price, e.g. 700000.");
      data.askingPrice = Math.round(input.amount);
      note(`Asking price set to ${money(input.amount)}.`);
      break;
    }
    case "intent_registered": {
      data.intentRegisteredAt = at;
      if (sale.stage === "PREPARE") data.stage = "LIST";
      note("Intent to Sell registered on the HDB Flat Portal.");
      break;
    }
    case "listed": {
      data.listedAt = at;
      data.listedWhere = input.where ? String(input.where).toUpperCase().slice(0, 20) : "HDB_PORTAL";
      if (input.agentName) data.agentName = String(input.agentName).slice(0, 80);
      if (input.agentRegNo) data.agentRegNo = String(input.agentRegNo).toUpperCase().slice(0, 12);
      if (sale.stage === "PREPARE") data.stage = "LIST";
      note(`Listed (${data.listedWhere}${input.agentName ? `, agent ${input.agentName}` : ""}).`);
      break;
    }
    case "offer": {
      if (!input.amount || input.amount < 50000) throw new Error("Give the offer amount, e.g. 695000.");
      const fee = input.optionFee == null ? null : Math.round(Number(input.optionFee));
      if (fee != null && (fee < 1 || fee > 1000)) throw new Error("The option fee must be between $1 and $1,000.");
      if (sale.intentRegisteredAt && daysUntil(addDays(sale.intentRegisteredAt, INTENT_WAIT_DAYS), at) > 0) {
        throw new Error(`HDB only allows an Option to Purchase ${INTENT_WAIT_DAYS} days after the Intent to Sell (registered ${dateOnly(sale.intentRegisteredAt)}).`);
      }
      data.offerAmount = Math.round(input.amount);
      data.optionFee = fee;
      data.otpGrantedAt = at;
      data.otpExpiresAt = addDays(at, OTP_DAYS);
      data.otpExercisedAt = null;
      data.stage = "OFFER";
      note(`Offer ${money(input.amount)}${fee != null ? `, option fee ${money(fee)}` : ""}; OTP granted, buyer has ${OTP_DAYS} days.`);
      break;
    }
    case "otp_exercised": {
      if (!sale.otpGrantedAt) throw new Error("Record the offer first (buyer offered X, option fee Y).");
      data.otpExercisedAt = at;
      data.resaleAppDueAt = addDays(at, RESALE_APP_DAYS);
      data.stage = "PAPERWORK";
      note(`Buyer exercised the OTP. Resale application due by ${dateOnly(addDays(at, RESALE_APP_DAYS))}.`);
      break;
    }
    case "otp_lapsed": {
      data.otpGrantedAt = null;
      data.otpExpiresAt = null;
      data.offerAmount = null;
      data.optionFee = null;
      data.stage = "LIST";
      note("OTP lapsed; back to listing.");
      break;
    }
    case "application_submitted": {
      data.resaleAppSubmittedAt = at;
      note("Resale application submitted (both halves).");
      break;
    }
    case "hdb_accepted": {
      data.hdbAcceptedAt = at;
      note("HDB accepted the resale application.");
      break;
    }
    case "completion_date": {
      data.completionAt = at;
      note(`Completion appointment on ${dateOnly(at)}.`);
      break;
    }
    case "completed": {
      data.completedAt = at;
      data.finalPrice = input.amount ? Math.round(input.amount) : sale.offerAmount;
      data.stage = "CLOSED";
      note(`Sale completed${data.finalPrice ? ` at ${money(data.finalPrice as number)}` : ""}.`);
      await prisma.flatWatch.deleteMany({ where: { workspaceId, town: sale.town, flatType: sale.flatType, street: sale.street, block: sale.block } });
      break;
    }
    case "cancelled": {
      data.cancelledAt = at;
      data.stage = "CLOSED";
      note(`Sale cancelled${input.text ? `: ${input.text.slice(0, 200)}` : ""}.`);
      break;
    }
    case "note": {
      if (!input.text) throw new Error("What should the note say?");
      note(String(input.text).slice(0, 500));
      break;
    }
    default:
      throw new Error(`Unknown event ${String(event)}.`);
  }
  data.notesJson = JSON.stringify(notes.slice(-50));
  return prisma.flatSale.update({ where: { id: sale.id }, data });
}

export interface SaleDeadline {
  key: string;
  label: string;
  dueAt: string;
  daysLeft: number;
}

/** Hard dates that can cost the sale, soonest first. */
export function deadlines(sale: SaleRow, now = new Date()): SaleDeadline[] {
  const out: SaleDeadline[] = [];
  if (sale.intentRegisteredAt && !sale.otpGrantedAt) {
    const earliest = addDays(sale.intentRegisteredAt, INTENT_WAIT_DAYS);
    if (daysUntil(earliest, now) > 0) out.push({ key: "intent_wait", label: "earliest day you may grant an Option to Purchase", dueAt: dateOnly(earliest)!, daysLeft: daysUntil(earliest, now) });
    const expires = addDays(sale.intentRegisteredAt, INTENT_VALID_DAYS);
    if (daysUntil(expires, now) <= 30) out.push({ key: "intent_expiry", label: "Intent to Sell expires (register again)", dueAt: dateOnly(expires)!, daysLeft: daysUntil(expires, now) });
  }
  if (sale.otpGrantedAt && sale.otpExpiresAt && !sale.otpExercisedAt) {
    out.push({ key: "otp", label: "buyer's last day to exercise the Option to Purchase", dueAt: dateOnly(sale.otpExpiresAt)!, daysLeft: daysUntil(sale.otpExpiresAt, now) });
  }
  if (sale.otpExercisedAt && sale.resaleAppDueAt && !sale.resaleAppSubmittedAt) {
    out.push({ key: "resale_app", label: "resale application due on the HDB Flat Portal (both halves)", dueAt: dateOnly(sale.resaleAppDueAt)!, daysLeft: daysUntil(sale.resaleAppDueAt, now) });
  }
  if (sale.completionAt && !sale.completedAt) {
    out.push({ key: "completion", label: "completion appointment at HDB", dueAt: dateOnly(sale.completionAt)!, daysLeft: daysUntil(sale.completionAt, now) });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

/** The checklist for a stage: plain steps with the official page for each. Money is explained only. */
export function checklist(stage: SaleStage, sale?: SaleRow | null): Array<{ step: string; link?: string; done?: boolean }> {
  switch (stage) {
    case "PREPARE":
      return [
        { step: "Check you can sell: Minimum Occupation Period met, and the buyer's citizenship and ethnic quota rules for your block (shown when you register on the HDB Flat Portal).", link: LINKS.hdbSelling },
        { step: `Pick an asking price. Recent buyers on your street paid ${sale?.askingLow && sale?.askingHigh ? `${money(sale.askingLow)} to ${money(sale.askingHigh)}` : "the range on the valuation"}; most sellers list near the top and settle near the middle.`, link: LINKS.flatWorth, done: Boolean(sale?.askingPrice) },
        { step: "Register your Intent to Sell on the HDB Flat Portal (Singpass). It is free, valid 12 months, and you may only grant an Option to Purchase 7 days after.", link: LINKS.hdbPortal, done: Boolean(sale?.intentRegisteredAt) },
        { step: "Get the flat ready: tidy, repair, take 10 to 15 bright photos (living room, kitchen, each bedroom, toilets, view, block exterior)." },
        { step: "Decide: sell yourself on the HDB listing service (free), or engage a CEA-registered agent (commission usually about 2%, negotiable). Ask NEXUS to check any agent's registration.", link: LINKS.ceaSelling },
      ];
    case "LIST":
      return [
        { step: "List the flat on the HDB Flat Portal's Resale Flat Listing service (owners can list there; PropertyGuru and 99.co take listings from agents only).", link: LINKS.hdbListing, done: Boolean(sale?.listedAt) },
        { step: "Use the listing text NEXUS drafted; keep the asking price and viewing slots up to date." },
        { step: "Before granting any Option, ask the buyer for a valid HDB Flat Eligibility (HFE) letter and agree the price and the option fee ($1 to $1,000).", link: LINKS.hdbSelling },
        { step: "Tell NEXUS when you have an offer: 'buyer offered 695k, option fee 1,000'." },
      ];
    case "OFFER":
      return [
        { step: "Grant the Option to Purchase using HDB's prescribed form only; the buyer then has 21 days to exercise it (NEXUS keeps this timer).", link: LINKS.hdbSelling },
        { step: "Do not grant another Option while this one is live." },
        { step: "If the buyer exercises, tell NEXUS 'buyer exercised the OTP'; if it lapses, say 'OTP lapsed' and the option fee is yours." },
      ];
    case "PAPERWORK":
      return [
        { step: "Within 7 days of the exercise, you and the buyer each submit your half of the resale application on the HDB Flat Portal, with the admin fee shown there.", link: LINKS.hdbPortal, done: Boolean(sale?.resaleAppSubmittedAt) },
        { step: "HDB checks and accepts the application, then both sides endorse the documents on the portal.", done: Boolean(sale?.hdbAcceptedAt) },
        { step: "Settle what is explained on your HDB dashboard: outstanding housing loan, CPF refund with accrued interest, property tax and town council charges up to completion. NEXUS lists these; it never touches the accounts." },
        { step: "HDB sets the completion appointment, usually about 8 weeks after acceptance. Tell NEXUS the date.", done: Boolean(sale?.completionAt) },
      ];
    case "COMPLETE":
      return [
        { step: "On completion day: hand over the keys, the flat is empty, utilities closed or transferred.", link: LINKS.hdbSelling },
        { step: "Tell NEXUS 'sale completed at 695k' to close the journey." },
      ];
    default:
      return [];
  }
}

/** A plain listing text from the valuation; the user edits it before posting. */
export function listingText(sale: SaleRow, value?: FlatValue | null): string {
  const type = sale.flatType.replace(" ROOM", "-room").toLowerCase();
  const where = sale.street ? `${sale.block ? `Blk ${sale.block} ` : ""}${titleCase(sale.street)}` : titleCase(sale.town);
  const comp = value?.sale.comparables?.[0];
  const lines = [
    `${type.replace(/^\w/, (c) => c.toUpperCase())} HDB flat for sale at ${where}, ${titleCase(sale.town)}.`,
    comp?.sqm ? `About ${comp.sqm} sqm${comp.remainingLease ? `, ${comp.remainingLease} lease remaining` : ""} (check your own flat's figures on the HDB Flat Portal).` : "",
    sale.askingPrice ? `Asking ${money(sale.askingPrice)}.` : "",
    "Well-kept unit; move-in condition. Near shops, food and transport.",
    "Viewings by appointment. Buyers need a valid HFE letter.",
    "Owner sale, no agent fee for the buyer.",
  ].filter(Boolean);
  return lines.join("\n");
}

function titleCase(text: string): string {
  return String(text || "").toLowerCase().replace(/(^|[\s/('-])([a-z])/g, (m, pre, ch) => pre + ch.toUpperCase());
}

export interface SaleStatus {
  id: string;
  label: string;
  stage: SaleStage;
  asking: { low: number | null; high: number | null; price: number | null };
  offer: { amount: number | null; optionFee: number | null; otpGranted: string | null; otpExpires: string | null; exercised: string | null } | null;
  deadlines: SaleDeadline[];
  checklist: ReturnType<typeof checklist>;
  nextStep: string;
  listingText: string | null;
  notes: Array<{ at: string; text: string }>;
  links: typeof LINKS;
}

/** Everything the assistant needs to answer "where am I with the sale?". */
export async function saleStatus(workspaceId: string, now = new Date()): Promise<SaleStatus | null> {
  const sale = await activeSale(workspaceId);
  if (!sale) return null;
  const stage = sale.stage as SaleStage;
  const list = checklist(stage, sale);
  const next = list.find((i) => !i.done)?.step || "Nothing pending in this stage.";
  let text: string | null = null;
  if (stage === "PREPARE" || stage === "LIST") {
    try {
      const value = await lookupFlat(sale.query);
      text = listingText(sale, isQuestion(value) ? null : value);
    } catch {
      text = listingText(sale, null);
    }
  }
  return {
    id: sale.id,
    label: sale.label,
    stage,
    asking: { low: sale.askingLow, high: sale.askingHigh, price: sale.askingPrice },
    offer: sale.offerAmount ? { amount: sale.offerAmount, optionFee: sale.optionFee, otpGranted: dateOnly(sale.otpGrantedAt), otpExpires: dateOnly(sale.otpExpiresAt), exercised: dateOnly(sale.otpExercisedAt) } : null,
    deadlines: deadlines(sale, now),
    checklist: list,
    nextStep: next,
    listingText: text,
    notes: JSON.parse(sale.notesJson || "[]").slice(-10),
    links: LINKS,
  };
}

/** One line per open journey for the daily brief: stage, next step, soonest deadline. */
export async function saleBriefLines(workspaceId: string, now = new Date()): Promise<string[]> {
  const sale = await activeSale(workspaceId);
  if (!sale) return [];
  const stage = sale.stage as SaleStage;
  const due = deadlines(sale, now);
  const soonest = due[0];
  const parts = [`Selling ${sale.label}: stage ${stage.toLowerCase()}`];
  if (soonest) parts.push(soonest.daysLeft < 0 ? `${soonest.label} was ${-soonest.daysLeft} day(s) ago (${soonest.dueAt})` : soonest.daysLeft === 0 ? `${soonest.label} is TODAY` : `${soonest.label} in ${soonest.daysLeft} day(s) (${soonest.dueAt})`);
  else parts.push(checklist(stage, sale).find((i) => !i.done)?.step.split(".")[0] || "nothing due");
  return [parts.join("; ") + "."];
}

/** Deadline nudges due now (2 days before and on the day), each sent once; returns the texts and marks them sent. */
export async function dueNudges(workspaceId: string, now = new Date()): Promise<string[]> {
  const sale = await activeSale(workspaceId);
  if (!sale) return [];
  const sent = new Set(sale.nudgedKeys.split(",").filter(Boolean));
  const texts: string[] = [];
  for (const d of deadlines(sale, now)) {
    if (d.key === "intent_wait") continue;
    for (const lead of [2, 0]) {
      const key = `${d.key}:${d.dueAt}:${lead}`;
      if (d.daysLeft === lead && !sent.has(key)) {
        texts.push(lead === 0 ? `Today: ${d.label} (${sale.label}).` : `In 2 days (${d.dueAt}): ${d.label} (${sale.label}).`);
        sent.add(key);
      }
    }
  }
  if (texts.length) await prisma.flatSale.update({ where: { id: sale.id }, data: { nudgedKeys: [...sent].slice(-40).join(",") } });
  return texts;
}
