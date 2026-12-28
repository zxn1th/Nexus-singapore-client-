import { z } from "zod";
import { errorMessage } from "@/lib/error-message";
import { NexusConnector, ConnectorToolDefinition, ConnectorExecutionContext, ConnectorToolResult, ConnectorConnectionTestResult, LOCAL_APPROVAL_CONNECTION } from "../../core/types";
import { prisma } from "../../../../prisma";
import { bookVisit, draftNextMessage } from "../../../real-estate/chat";
import { LEAD_SOURCES, LeadInput, PAYMENT_LABEL, PROPERTY_TYPE_LABEL, PURPOSE_LABEL, QUESTION_LABEL, SOURCE_LABEL, TIMELINE_LABEL, VisitInput, sgDay, sgInstant, sgWhen, sgd } from "../../../real-estate/rules";
import { activeListings, createLead, getDashboard, getLeadDetail, listAgents, listLeads, requireRea, requireReaManager, type LeadView } from "../../../real-estate/service";

/**
 * Real Estate Automator tools for the Property Agent Assistant only (see agent-tool-access.ts).
 * It can read leads, listings, visits and follow-ups, and put a draft message in the Automator's
 * own approval list. Adding a lead or booking a visit from the chat is queued in NEXUS > Approvals
 * and saved only after the owner or an admin presses Approve. Nothing here sends a message.
 * Every tool checks the caller is in the workspace and the Property Agent Pack is on.
 * Buyers' phone numbers and emails are never returned to the AI: it does not need them.
 */

export const REAL_ESTATE_CONNECTOR_KEY = "real_estate_automator";
const NOTE = "Drafts and records only. NEXUS does not send messages or contact buyers. Scores come from example rules the owner can change.";

const leadRef = z.string().min(1).max(120).describe("The lead's id, or the buyer's name");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Date as YYYY-MM-DD (Singapore)");
const time = z.string().regex(/^\d{2}:\d{2}$/).describe("Time as HH:MM, 24-hour, Singapore time");

const leadListInput = z.object({
  band: z.enum(["HOT", "WARM", "COLD"]).optional(),
  search: z.string().max(80).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
const visitToolInput = z.object({
  lead: leadRef,
  property: z.string().min(1).max(200).describe("The property to visit, in the user's words"),
  day,
  time,
  agentName: z.string().min(1).max(80).describe("Who takes the visit: a workspace member or an agent named in Settings"),
});

function brief(l: LeadView) {
  return {
    id: l.id,
    name: l.name,
    demo: l.isDemo,
    score: l.score,
    band: l.band,
    status: l.status,
    source: l.sources.map((s) => SOURCE_LABEL[s]).join(", "),
    budget: l.budgetSgd ? sgd(l.budgetSgd) : null,
    location: l.location,
    propertyType: l.propertyType ? PROPERTY_TYPE_LABEL[l.propertyType] : null,
    timeline: l.timeline ? TIMELINE_LABEL[l.timeline] : null,
    purpose: l.purpose ? PURPOSE_LABEL[l.purpose] : null,
    payment: l.payment.map((p) => PAYMENT_LABEL[p]).join(" + ") || null,
    nextQuestion: l.nextQuestion ? QUESTION_LABEL[l.nextQuestion] : null,
    mayNotBeMessaged: l.blocked,
    needsYourAnswer: l.needsAnswer,
  };
}

async function queueApproval(context: ConnectorExecutionContext, toolKey: string, toolName: string, summary: string, input: unknown) {
  return prisma.pendingAction.create({
    data: {
      workspaceId: context.workspaceId,
      requestedByUserId: context.userId,
      connectionId: LOCAL_APPROVAL_CONNECTION,
      connectorKey: REAL_ESTATE_CONNECTOR_KEY,
      toolKey,
      toolName,
      summary: summary.slice(0, 500),
      inputJson: JSON.stringify(input),
      commandId: context.commandId,
      agentDeploymentId: context.agentDeploymentId,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
    },
  });
}

export class RealEstateConnector implements NexusConnector {
  readonly key = REAL_ESTATE_CONNECTOR_KEY;
  readonly name = "Real Estate Automator";
  readonly category = "CRM" as const;
  readonly description =
    "Part of the Property Agent Pack. Lets the Property Agent Assistant read your leads, listings, site visits and follow-ups, draft the next WhatsApp message for your approval, and ask to add a lead or book a visit. Drafts and records only: NEXUS sends nothing.";
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly supportsWebhooks = false;
  readonly iconKey = "building";

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    return { success: true, status: "CONNECTED", accountIdentifier: "Real Estate Automator (kept in this workspace)", latencyMs: 0, message: NOTE };
  }

  listTools(): ConnectorToolDefinition[] {
    const base = { actionClass: "READ_EXTERNAL" as const, riskLevel: "LOW" as const, requiredScopes: [] };
    return [
      { ...base, key: "realestate.overview", name: "Real Estate Overview", description: "Counts of leads by HOT, WARM and COLD, visits this week, follow-ups due today and messages waiting for approval.", inputSchema: z.object({}) },
      {
        ...base,
        key: "realestate.leads",
        name: "List Leads",
        description: "List leads with score, band, status and what the buyer has answered. Filter by band or by words in the name or area.",
        inputSchema: leadListInput,
      },
      { ...base, key: "realestate.lead", name: "Open a Lead", description: "One lead in full: answers, score breakdown, the agent's own listings that fit, recent chat, visits and follow-ups.", inputSchema: z.object({ lead: leadRef }) },
      { ...base, key: "realestate.listings", name: "My Listings", description: "The agent's own listings with the prices the agent typed. The only prices that may ever be quoted.", inputSchema: z.object({}) },
      {
        ...base,
        key: "realestate.draft_message",
        name: "Draft the Next Message",
        description: "Draft the next message for a lead (the next of the 6 questions, or the thank-you). The draft goes to the Real Estate Automator page, where the user approves, edits or rejects it. It is never sent by NEXUS.",
        inputSchema: z.object({ lead: leadRef }),
      },
      {
        ...base,
        key: "realestate.add_lead",
        name: "Ask to Add a Lead",
        description: `Ask to add a new lead. It is saved only after the owner or an admin presses Approve in NEXUS. Needs the buyer's name and a phone or an email. Source is one of: ${LEAD_SOURCES.join(", ")}. Only use details the user gave; never guess a phone, a budget or consent.`,
        inputSchema: z.object({
          name: z.string().min(1).max(80),
          phone: z.string().max(40).optional(),
          email: z.string().max(200).optional(),
          source: z.enum(LEAD_SOURCES),
          sourceNote: z.string().max(200).optional(),
          consent: z.enum(["NO", "NOT_RECORDED"]).optional().describe("Use NO only if the user said the buyer does not want to be contacted. Consent YES can only be recorded by a person on the Real Estate Automator page."),
        }),
      },
      {
        ...base,
        key: "realestate.book_visit",
        name: "Ask to Book a Site Visit",
        description: "Ask to book a site visit for a HOT or WARM lead. It is saved only after the owner or an admin presses Approve in NEXUS. Kept in NEXUS only; nothing is added to any calendar. Only use a date, time, property and agent the user gave.",
        inputSchema: visitToolInput,
      },
    ];
  }

  /** Runs an action the owner or an admin approved (queued by realestate.add_lead or realestate.book_visit). */
  async executeApproved(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const where = `Open Real Estate Automator in NEXUS (/app/w/${context.workspaceId}/real-estate).`;
    const fail = (message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code: "REAL_ESTATE_SAVE_FAILED", message, recoverable: true }, fetchedAt, isLive: false });
    try {
      // Only the owner or an admin may approve, whichever screen or chat the approval came from.
      await requireReaManager(context.userId, context.workspaceId);
      if (toolKey === "realestate.add_lead_save") {
        const res = await createLead(context.userId, context.workspaceId, input, "ASK");
        if (!res.lead) return fail(`Not added: ${res.duplicate?.name || "a lead"} already has this phone or email. ${where}`);
        return { success: true, status: "SUCCESS", data: { id: res.lead.id, name: res.lead.name, message: `Lead added. ${where}` }, fetchedAt, isLive: true };
      }
      if (toolKey === "realestate.book_visit_save") {
        const res = await bookVisit(context.userId, context.workspaceId, input);
        if (!res.visit) return fail(`Not booked: ${res.clash?.agentName || "that agent"} already has a visit within an hour of this time. Book it on the Site visits tab to choose. ${where}`);
        return { success: true, status: "SUCCESS", data: { id: res.visit.id, message: `Visit booked for ${sgWhen(new Date(res.visit.startsAt))}. Its messages are waiting for approval. Nothing was added to any calendar. ${where}` }, fetchedAt, isLive: true };
      }
      return fail(`${toolKey} cannot be approved here.`);
    } catch (err) {
      return fail(err instanceof z.ZodError ? err.issues[0]?.message || "Check the details and try again." : errorMessage(err, "That could not be saved."));
    }
  }

  async executeTool(toolKey: string, context: ConnectorExecutionContext, input: Record<string, unknown>): Promise<ConnectorToolResult> {
    const fetchedAt = new Date().toISOString();
    const ws = context.workspaceId;
    const user = context.userId;
    const ok = (data: Record<string, unknown>): ConnectorToolResult => ({ success: true, status: "SUCCESS", data: { ...data, note: NOTE }, fetchedAt, isLive: true });
    const fail = (code: string, message: string): ConnectorToolResult => ({ success: false, status: "FAILED", error: { code, message, recoverable: true }, fetchedAt, isLive: false });
    const one = async (value: unknown): Promise<LeadView | ConnectorToolResult> => {
      const ref = leadRef.parse(value).trim();
      if (!ref) return fail("INVALID_INPUT", "Enter a lead ID or a name.");
      const leads = await listLeads(user, ws);
      const text = ref.toLowerCase();
      const found = leads.filter((l) => l.id === ref || l.name.toLowerCase() === text);
      const loose = found.length ? found : leads.filter((l) => l.name.toLowerCase().includes(text));
      if (loose.length === 0) return fail("NOT_FOUND", `NEXUS found no lead matching "${ref}".`);
      if (loose.length > 1) return fail("AMBIGUOUS", `More than one lead matches "${ref}": ${loose.slice(0, 5).map((l) => l.name).join("; ")}. Say which one.`);
      return loose[0];
    };
    const isFail = (x: LeadView | ConnectorToolResult): x is ConnectorToolResult => "success" in x;

    try {
      // Every tool: the caller must be in the workspace and the Property Agent Pack must be on.
      await requireRea(user, ws);
      switch (toolKey) {
        case "realestate.overview": {
          const d = await getDashboard(user, ws);
          const c = d.counts;
          return ok({
            leads: c.leads,
            hot: c.hot,
            warm: c.warm,
            cold: c.cold,
            notScored: c.unscored,
            visitsThisWeek: d.visitsThisWeek.map((v) => ({ when: sgWhen(new Date(v.startsAt)), lead: v.leadName, property: v.propertyText, agent: v.agentName })),
            followUpsDueToday: d.dueToday.map((f) => ({ lead: f.leadName, day: f.dayOffset })),
            messagesWaitingForApproval: d.awaiting.map((m) => ({ lead: m.leadName, text: m.text })).slice(0, 10),
            commissionEstimate: c.commission === null ? "Not shown: the owner has not set a commission rate." : `${sgd(c.commission)} if every HOT and WARM lead closes, at the owner's rate of ${c.commissionRate}%`,
            leadsNeedingYourAnswer: c.needsAnswer,
          });
        }
        case "realestate.leads": {
          const { band, search: query, limit = 20 } = leadListInput.parse(input);
          const search = query?.trim().toLowerCase();
          const leads = (await listLeads(user, ws)).filter((l) => (!band || l.band === band) && (!search || `${l.name} ${l.location || ""}`.toLowerCase().includes(search)));
          return ok({ total: leads.length, leads: leads.slice(0, limit).map(brief) });
        }
        case "realestate.lead": {
          const lead = await one(input.lead);
          if (isFail(lead)) return lead;
          const d = await getLeadDetail(user, ws, lead.id);
          return ok({
            ...brief(d.lead),
            scoreBreakdown: d.lead.breakdown,
            listingsThatFit: d.matches.map((m) => ({ title: m.listing.title, price: sgd(m.listing.priceSgd), why: m.why })),
            recentChat: d.messages.slice(-8).map((m) => ({ from: m.direction === "IN" ? "Buyer" : "Agent", status: m.status, text: m.text })),
            visits: d.visits.map((v) => ({ when: sgWhen(new Date(v.startsAt)), property: v.propertyText, agent: v.agentName, status: v.status })),
            followUps: d.followUps.map((f) => ({ day: f.dayOffset, dueOn: f.dueOn, status: f.status })),
            followUpsPaused: d.lead.followUpPaused,
          });
        }
        case "realestate.listings":
          return ok({ listings: (await activeListings(ws)).map((l) => ({ title: l.title, type: PROPERTY_TYPE_LABEL[l.propertyType], area: l.area, price: sgd(l.priceSgd), demo: l.isDemo })) });
        case "realestate.draft_message": {
          const lead = await one(input.lead);
          if (isFail(lead)) return lead;
          if (lead.blocked) return fail("BLOCKED", lead.blocked);
          if (lead.needsConsentTick) return fail("CONSENT_NEEDED", `No consent is on record for ${lead.name}. Open the lead on the Real Estate Automator page and tick "I have this buyer's consent" before drafting.`);
          const message = await draftNextMessage(user, ws, lead.id);
          if (!message) return ok({ message: `All 6 questions are answered for ${lead.name} and the thank-you message is done. Nothing more to draft.` });
          return ok({ draft: message.text, english: message.textEn, status: "Waiting for approval", message: `Draft ready for ${lead.name}. It is NOT sent. Open Real Estate Automator in NEXUS (/app/w/${ws}/real-estate), WhatsApp agent tab, to approve, edit or reject it.` });
        }
        case "realestate.add_lead": {
          const data = LeadInput.parse({ ...input, consent: input.consent === "NO" ? "NO" : "NOT_RECORDED" });
          if (!String(data.phone || "").trim() && !String(data.email || "").trim()) return fail("NEEDS_CONTACT", "Ask the user for the buyer's phone or email first.");
          const action = await queueApproval(context, "realestate.add_lead_save", "Add a lead", `Add lead: ${data.name} (${SOURCE_LABEL[data.source]}). Consent: ${data.consent === "YES" ? "yes" : data.consent === "NO" ? "no" : "not recorded"}.`, data);
          return ok({ approvalId: action.id, status: "Waiting for approval", message: "NOT added yet. The owner or an admin must press Approve in NEXUS (the Approve card in this chat, or the Approvals page). Tell the user this." });
        }
        case "realestate.book_visit": {
          const booking = visitToolInput.parse(input);
          const lead = await one(booking.lead);
          if (isFail(lead)) return lead;
          if (lead.band !== "HOT" && lead.band !== "WARM") return fail("NOT_READY", `Visits are for HOT and WARM leads. ${lead.name} is ${lead.band || "not scored yet"}.`);
          const agents = await listAgents(ws);
          const agent = agents.find((a) => a.name.toLowerCase() === booking.agentName.trim().toLowerCase());
          if (!agent) return fail("UNKNOWN_AGENT", `"${booking.agentName}" is not on the agent list. The agents are: ${agents.map((a) => a.name).join(", ") || "none yet"}.`);
          const startsAt = sgInstant(booking.day, booking.time);
          if (sgDay(startsAt) < sgDay(new Date())) return fail("PAST", "That date has passed. Ask the user for a new date.");
          const data = VisitInput.parse({ leadId: lead.id, propertyText: booking.property, day: booking.day, time: booking.time, agentUserId: agent.userId, agentName: agent.name });
          const action = await queueApproval(context, "realestate.book_visit_save", "Book a site visit", `Book a site visit: ${lead.name}, ${booking.property}, ${sgWhen(startsAt)}, with ${agent.name}. Kept in NEXUS only.`, data);
          return ok({ approvalId: action.id, status: "Waiting for approval", message: "NOT booked yet. The owner or an admin must press Approve in NEXUS (the Approve card in this chat, or the Approvals page). Tell the user this." });
        }
        default:
          return fail("UNKNOWN_TOOL", `${toolKey} is not a Real Estate Automator tool.`);
      }
    } catch (err) {
      return fail("REAL_ESTATE_FAILED", err instanceof z.ZodError ? err.issues[0]?.message || "Check the details and try again." : errorMessage(err, "Real Estate Automator could not do that."));
    }
  }
}
