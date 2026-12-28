import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { connectorService } from "@/lib/nexus/connectors/service";
import { prisma } from "@/lib/prisma";
import { addPackAgent, hasActiveAgentAccess } from "@/lib/workspaces/agent.service";
import { checkWindowRateLimit, rateLimitMessage } from "@/lib/nexus/rate-limit";
import { suggestListingsFromBrain } from "@/lib/nexus/real-estate/brain";
import { bookVisit, buyerSays, decideMessage, draftFollowUp, draftNextMessage, listFollowUps, listVisits, setFollowUpsPaused, setVisitStatus, simulateBuyer } from "@/lib/nexus/real-estate/chat";
import { loadDemo, removeDemo } from "@/lib/nexus/real-estate/demo";
import { checkGmailEnquiries, gmailConnected } from "@/lib/nexus/real-estate/gmail";
import { ReaInputError, TOOL_STACK, addDays, sgDay } from "@/lib/nexus/real-estate/rules";
import { ReaNotFoundError, activeListings, createLead, createListing, deleteLead, exportLeadsCsv, getDashboard, getLeadDetail, listAgents, listLeads, readSettings, removeListing, requireRea, requireReaManager, saveSettings, updateLead } from "@/lib/nexus/real-estate/service";
import { WORKFLOWS, getWorkflow, toN8nJson, workflowFileName } from "@/lib/nexus/real-estate/workflows";

export const runtime = "nodejs";

type Props = { params: Promise<{ workspaceId: string }> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const download = (body: string, type: string, fileName: string) =>
  new Response(body, { headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * Reads for Real Estate Automator (Property Agent Pack). `view` picks what is read:
 * dashboard, leads, lead, visits, followups, listings, settings, workflows, workflowFile, export.
 * Every read checks the user is in the workspace and the pack is on.
 */
export async function GET(request: Request, props: Props) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const url = new URL(request.url);
    const view = url.searchParams.get("view") || "dashboard";
    switch (view) {
      case "dashboard":
        return json({ dashboard: await getDashboard(user.id, workspaceId), tools: TOOL_STACK, assistantInTeam: await assistantInTeam(workspaceId) });
      case "leads":
        return json({ leads: await listLeads(user.id, workspaceId) });
      case "lead":
        return json(await getLeadDetail(user.id, workspaceId, String(url.searchParams.get("id") || "")));
      case "visits": {
        const today = sgDay(new Date());
        const from = url.searchParams.get("from") || today;
        const to = url.searchParams.get("to") || addDays(from, 7);
        if (!DAY.test(from) || !DAY.test(to)) throw new ReaInputError("Pick a valid date.");
        const visits = await listVisits(user.id, workspaceId, from, to);
        return json({ visits, agents: await listAgents(workspaceId), listings: await activeListings(workspaceId), today });
      }
      case "followups":
        return json({ followUps: await listFollowUps(user.id, workspaceId), today: sgDay(new Date()) });
      case "listings":
        await requireRea(user.id, workspaceId);
        return json({ listings: await activeListings(workspaceId) });
      case "settings": {
        const access = await requireRea(user.id, workspaceId);
        return json({ settings: await readSettings(workspaceId), agents: await listAgents(workspaceId), gmailConnected: await gmailConnected(workspaceId), canManage: access.canManage });
      }
      case "workflows":
        await requireRea(user.id, workspaceId);
        return json({
          tools: TOOL_STACK,
          workflows: WORKFLOWS.map((w) => ({ key: w.key, name: w.name, summary: w.summary, edges: w.edges, nodes: w.nodes.map((n) => ({ name: n.name, kind: n.kind, tool: n.tool, detail: n.detail, setup: n.setup, col: n.col, row: n.row })) })),
        });
      case "workflowFile": {
        await requireRea(user.id, workspaceId);
        const workflow = getWorkflow(String(url.searchParams.get("key") || ""));
        if (!workflow) throw new ReaNotFoundError("That workflow does not exist.");
        return download(JSON.stringify(toN8nJson(workflow), null, 2), "application/json", workflowFileName(workflow));
      }
      case "export": {
        const csv = await exportLeadsCsv(user.id, workspaceId, url.searchParams.get("includeBlocked") === "1");
        return download(`﻿${csv}`, "text/csv", `nexus-leads-${sgDay(new Date())}.csv`);
      }
      default:
        throw new ReaInputError("Unknown view.");
    }
  } catch (error) {
    return failure(error);
  }
}

/** Whether the Property Agent Assistant is running in this workspace's team. */
async function assistantInTeam(workspaceId: string): Promise<boolean> {
  const deployment = await prisma.agentDeployment.findFirst({
    where: { workspaceId, status: "DEPLOYED", workspace: { status: "ACTIVE" }, agentDefinition: { key: "property_agent_assistant" } },
    include: { agentDefinition: true, entitlement: true },
  });
  return Boolean(deployment && hasActiveAgentAccess(deployment));
}

const id = z.string().min(1).max(40);
const Post = z.discriminatedUnion("action", [
  z.object({ action: z.literal("addLead"), lead: z.unknown(), choice: z.enum(["ASK", "ADD_SOURCE", "ADD_ANYWAY"]).default("ASK") }),
  z.object({ action: z.literal("updateLead"), id, patch: z.unknown() }),
  z.object({ action: z.literal("deleteLead"), id }),
  z.object({ action: z.literal("draft"), leadId: id, consentTick: z.boolean().optional(), holding: z.boolean().optional() }),
  z.object({ action: z.literal("buyerSays"), leadId: id, text: z.string().max(2000) }),
  z.object({ action: z.literal("simulate"), leadId: id }),
  z.object({ action: z.literal("decide"), messageId: id, decision: z.enum(["APPROVE", "EDIT", "REJECT"]), text: z.string().max(2000).optional() }),
  z.object({ action: z.literal("draftFollowUp"), id }),
  z.object({ action: z.literal("pauseFollowUps"), leadId: id, paused: z.boolean() }),
  z.object({ action: z.literal("bookVisit"), visit: z.unknown(), confirmClash: z.boolean().optional() }),
  z.object({ action: z.literal("visitStatus"), id, status: z.enum(["DONE", "CANCELLED"]) }),
  z.object({ action: z.literal("addListing"), listing: z.unknown(), fromBrain: z.boolean().optional() }),
  z.object({ action: z.literal("removeListing"), id }),
  z.object({ action: z.literal("saveSettings"), settings: z.unknown() }),
  z.object({ action: z.literal("loadDemo") }),
  z.object({ action: z.literal("removeDemo") }),
  z.object({ action: z.literal("checkGmail") }),
  z.object({ action: z.literal("brainListings") }),
  z.object({ action: z.literal("addAssistant") }),
]);

/** Actions that may call the user's AI service: capped per user so a stuck screen cannot run up a bill. */
const AI_ACTIONS = new Set(["draft", "buyerSays", "simulate", "draftFollowUp", "bookVisit", "checkGmail"]);

/**
 * Every change in Real Estate Automator. Nothing here sends a message to a buyer: "decide" with
 * APPROVE only marks a draft approved and returns a WhatsApp link the user opens and sends themselves.
 * Who may do what (member, or owner/admin only) is checked inside each service function.
 */
export async function POST(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    const body = Post.parse(await readJson(request));
    if (AI_ACTIONS.has(body.action)) {
      const limit = checkWindowRateLimit(`real-estate-ai:${user.id}`, 120, 60 * 60 * 1000);
      if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
    }
    switch (body.action) {
      case "addLead":
        return json(await createLead(user.id, workspaceId, body.lead, body.choice));
      case "updateLead":
        return json({ lead: await updateLead(user.id, workspaceId, body.id, body.patch) });
      case "deleteLead":
        await deleteLead(user.id, workspaceId, body.id);
        return json({ ok: true });
      case "draft":
        return json({ message: await draftNextMessage(user.id, workspaceId, body.leadId, { consentTick: body.consentTick, holding: body.holding }) });
      case "buyerSays":
        return json(await buyerSays(user.id, workspaceId, body.leadId, body.text));
      case "simulate":
        return json(await simulateBuyer(user.id, workspaceId, body.leadId));
      case "decide":
        return json(await decideMessage(user.id, workspaceId, body.messageId, { decision: body.decision, text: body.text }));
      case "draftFollowUp":
        return json({ message: await draftFollowUp(user.id, workspaceId, body.id) });
      case "pauseFollowUps":
        await setFollowUpsPaused(user.id, workspaceId, body.leadId, body.paused);
        return json({ ok: true });
      case "bookVisit":
        return json(await bookVisit(user.id, workspaceId, body.visit, { confirmClash: body.confirmClash }));
      case "visitStatus":
        await setVisitStatus(user.id, workspaceId, body.id, body.status);
        return json({ ok: true });
      case "addListing":
        return json({ listing: await createListing(user.id, workspaceId, body.listing, body.fromBrain ? "BRAIN" : "MANUAL") });
      case "removeListing":
        await removeListing(user.id, workspaceId, body.id);
        return json({ ok: true });
      case "saveSettings":
        return json({ settings: await saveSettings(user.id, workspaceId, body.settings) });
      case "loadDemo":
        return json(await loadDemo(user.id, workspaceId));
      case "removeDemo":
        return json(await removeDemo(user.id, workspaceId));
      case "checkGmail": {
        const limit = checkWindowRateLimit(`real-estate-gmail:${user.id}`, 10, 60 * 60 * 1000);
        if (!limit.allowed) return json({ error: rateLimitMessage(limit.retryAfterMs) }, 429);
        return json(await checkGmailEnquiries(user.id, workspaceId, { executeTool: (call) => connectorService.executeTool(call) }));
      }
      case "brainListings":
        return json({ suggestions: await suggestListingsFromBrain(user.id, workspaceId) });
      case "addAssistant":
        // Owner or admin, and only while the Property Agent Pack is on.
        await requireReaManager(user.id, workspaceId);
        await addPackAgent(workspaceId, user.id, "property_agent_assistant");
        return json({ assistantInTeam: true });
    }
  } catch (error) {
    return failure(error);
  }
}
