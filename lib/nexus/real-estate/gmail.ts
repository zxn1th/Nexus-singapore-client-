import { prisma } from "../../prisma";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import { defaultAiDeps, firstJson, resolveAi, type ReaAiDeps } from "./ai";
import { MAX_NAME, ReaBlockedError, normaliseEmail, normalisePhone, parseBudget, parsePropertyType, type PropertyType } from "./rules";
import { requireReaManager } from "./service";

/**
 * "Check Gmail for enquiries": reads recent emails through the user's own Gmail connection (read
 * only) and shows the ones that look like buyer enquiries. Nothing is saved here. The user confirms
 * each one, and it is then added through the normal Add lead path with the source "Gmail".
 * Only the subject and Gmail's short preview of each email are used. When an AI is set up, that
 * text goes to the AI service the user chose in AI Setup to pick out the details; the screen says
 * so before the button is pressed. Every detail the AI returns is checked against the email text.
 * Owner or admin only.
 */

const GMAIL_CONNECTOR = "google_gmail";
const SEARCH_TOOL = "gmail.search_messages";
const SEARCH_QUERY = 'newer_than:14d -from:me -category:promotions (property OR condo OR HDB OR flat OR viewing OR enquiry OR inquiry OR "interested in")';
const MAX_EMAILS = 15;

export interface GmailToolCall {
  workspaceId: string;
  userId: string;
  connectionId: string;
  toolKey: string;
  input: Record<string, unknown>;
}
export interface GmailDeps {
  executeTool: (call: GmailToolCall) => Promise<{ success: boolean; data?: unknown }>;
  ai?: ReaAiDeps;
}

export interface EnquirySuggestion {
  name: string;
  phone: string | null;
  budgetSgd: number | null;
  location: string | null;
  propertyType: PropertyType | null;
}
export interface GmailEnquiry {
  messageId: string;
  from: string;
  email: string;
  subject: string;
  preview: string;
  date: string;
  suggested: EnquirySuggestion;
  /** A lead with this email is already in the inbox. */
  existingLeadId: string | null;
}
export interface GmailCheckResult {
  enquiries: GmailEnquiry[];
  /** Whether the email text was sent to the user's AI service to pick out details. */
  usedAi: boolean;
}

export async function gmailConnected(workspaceId: string): Promise<boolean> {
  return Boolean(await gmailConnection(workspaceId));
}

async function gmailConnection(workspaceId: string) {
  return prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: GMAIL_CONNECTOR } },
    orderBy: { connectedAt: "desc" },
    select: { id: true },
  });
}

const oneLine = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** `"Tan Ah Kow" <tan@example.com>` gives the name and the email. */
export function parseFrom(header: string): { name: string; email: string | null } {
  const raw = oneLine(header, 300);
  const angle = raw.match(/^(.*)<([^<>\s]+@[^<>\s]+)>\s*$/);
  const address = angle ? angle[2] : (raw.match(/[^\s<>"]+@[^\s<>"]+/) || [""])[0];
  let email: string | null = null;
  try {
    email = normaliseEmail(address);
  } catch {
    email = null;
  }
  const name = oneLine((angle ? angle[1] : "").replace(/["']/g, ""), MAX_NAME);
  return { name: name || (email ? email.split("@")[0] : ""), email };
}

const SG_PHONE = /(?:\+?65[\s-]?)?\b[689]\d{3}[\s-]?\d{4}\b/;

function phoneIn(text: string): string | null {
  const hit = text.match(SG_PHONE);
  if (!hit) return null;
  try {
    return normalisePhone(hit[0]);
  } catch {
    return null;
  }
}

/** What the rules alone can read from the email. */
function byRules(fromName: string, text: string): EnquirySuggestion {
  return { name: fromName, phone: phoneIn(text), budgetSgd: parseBudget(text), location: null, propertyType: parsePropertyType(text) };
}

const SYSTEM = `You read short previews of emails sent to a property agent in Singapore and pick out buyer details.
For each numbered email reply with one item. Use only what the email says. If a detail is not in the email, use an empty string. Never guess.
Reply with JSON only: {"items":[{"n":1,"isEnquiry":true,"name":"","phone":"","budget":"","location":"","propertyType":""}]}
- isEnquiry: true only when a person is asking about buying, renting or viewing a property. Newsletters, adverts, receipts and system emails are false.
- budget: the amount exactly as written in the email. location: the area exactly as written. propertyType: HDB, Condo, EC or Landed.
${DATA_BLOCK_RULE}`;

interface RawItem {
  id: string;
  from: string;
  subject: string;
  snippet: string;
  date: string;
}

/** Asks the user's AI which emails are enquiries and what they say. Null when there is no AI or it fails. */
async function byAi(workspaceId: string, userId: string, items: RawItem[], deps: ReaAiDeps): Promise<Map<number, Record<string, unknown>> | null> {
  const runtime = await resolveAi(workspaceId, userId, deps);
  if (!runtime) return null;
  try {
    const emails = items.map((m, i) => wrapExtract(`Email ${i + 1}`, `From: ${parseFrom(m.from).name || "(no name)"}\nSubject: ${m.subject}\nPreview: ${m.snippet}`)).join("\n\n");
    const res = await runtime.adapter.generate(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: `${emails}\n\nWrite the JSON now.` },
      ],
      { maxTokens: 1500, temperature: 0, timeoutMs: 60000 },
      runtime.config
    );
    const parsed = firstJson(String(res?.text || ""));
    if (!parsed || !Array.isArray(parsed.items)) return null;
    const out = new Map<number, Record<string, unknown>>();
    for (const item of parsed.items) if (item && typeof item === "object" && Number.isInteger((item as { n?: unknown }).n)) out.set((item as { n: number }).n, item as Record<string, unknown>);
    return out;
  } catch {
    return null;
  }
}

/** Keeps an AI detail only when it can be found in the email itself. */
function checked(ai: Record<string, unknown>, fromName: string, text: string): EnquirySuggestion {
  const lower = text.toLowerCase();
  const said = (value: unknown, max: number) => {
    const v = oneLine(value, max);
    return v && lower.includes(v.toLowerCase()) ? v : "";
  };
  const base = byRules(fromName, text);
  const budgetText = said(ai.budget, 40);
  const phoneText = said(ai.phone, 20);
  return {
    name: said(ai.name, MAX_NAME) || base.name,
    phone: (phoneText && phoneIn(phoneText)) || base.phone,
    budgetSgd: (budgetText && parseBudget(budgetText)) || base.budgetSgd,
    location: said(ai.location, MAX_NAME) || null,
    // The property type is always read from the email by the rules, never taken from the AI.
    propertyType: base.propertyType,
  };
}

export async function checkGmailEnquiries(userId: string, workspaceId: string, deps: GmailDeps): Promise<GmailCheckResult> {
  await requireReaManager(userId, workspaceId);
  const connection = await gmailConnection(workspaceId);
  if (!connection) throw new ReaBlockedError("Gmail is not connected. Connect Gmail on the Integrations page first.");

  let res: { success: boolean; data?: unknown };
  try {
    res = await deps.executeTool({ workspaceId, userId, connectionId: connection.id, toolKey: SEARCH_TOOL, input: { query: SEARCH_QUERY, limit: MAX_EMAILS } });
  } catch {
    res = { success: false };
  }
  if (!res.success) throw new ReaBlockedError("NEXUS could not read Gmail just now. Check the Gmail connection on the Integrations page and try again.");

  const list = (res.data as { messages?: unknown } | undefined)?.messages;
  const items: RawItem[] = (Array.isArray(list) ? list : [])
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
    .slice(0, MAX_EMAILS)
    .map((m) => ({ id: oneLine(m.id, 100), from: oneLine(m.from, 300), subject: oneLine(m.subject, 200), snippet: oneLine(m.snippet, 400), date: oneLine(m.date, 60) }))
    .filter((m) => m.id && m.from);
  if (items.length === 0) return { enquiries: [], usedAi: false };

  const ai = await byAi(workspaceId, userId, items, deps.ai || defaultAiDeps());
  const enquiries: GmailEnquiry[] = [];
  for (const [i, m] of items.entries()) {
    const from = parseFrom(m.from);
    if (!from.email) continue;
    const verdict = ai?.get(i + 1);
    if (verdict && verdict.isEnquiry === false) continue;
    const text = `${m.subject}\n${m.snippet}`;
    const existing = await prisma.reaLead.findFirst({ where: { workspaceId, email: from.email }, select: { id: true } });
    enquiries.push({
      messageId: m.id,
      from: m.from,
      email: from.email,
      subject: m.subject,
      preview: m.snippet,
      date: m.date,
      suggested: verdict ? checked(verdict, from.name, text) : byRules(from.name, text),
      existingLeadId: existing?.id ?? null,
    });
  }
  return { enquiries, usedAi: Boolean(ai) };
}
