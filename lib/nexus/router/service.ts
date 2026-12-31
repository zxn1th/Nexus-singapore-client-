import { groundingTask } from "../execution/grounding";
import { getAIProvider } from "@/lib/ai/registry";
import { deterministicFallbackAllowed } from "@/lib/ai/fallback-policy";
import { tryResolveNavigationIntent } from "./navigation";
import { isFlatRequest } from "./flat-intent";
import { featureAvailable } from "../product-profile";
import { isSafetyRequest } from "./safety-intent";
import { smallBusinessAgentFor, SMALL_BUSINESS_ROUTE_REASON } from "./small-business-intent";
import {
  NexusRouterInput,
  RoutingPlan,
  RoutingPlanSchema,
} from "./schemas";
import type { GenerateStructuredOptions, ModelMessage } from "@/lib/ai/types";

/**
 * Builds the strict, server-only router system prompt (Sections 17, 22, 28-31, 71, 76)
 */
function buildRouterSystemPrompt(input: NexusRouterInput): string {
  const eligibleAgentsList = input.eligibleAgents.map((a) => ({
    agentKey: a.agentKey,
    name: a.name,
    category: a.category,
    role: a.role,
    capabilities: a.capabilities,
  }));

  return `You are the NEXUS Intelligent Workforce Command Router.
Your mission is to analyze user commands and make deterministic, safe, and auditable routing decisions for deployed neural agents.

PLATFORM POLICY & RULES:
1. WORKSPACE ISOLATION: You can ONLY route to agents present in the ELIGIBLE_AGENTS list below by their agentKey (e.g. "communication", "code", "social_media", "research", "general"). Never invent agents.
2. PREFER ONE AGENT: Default to SINGLE_AGENT. Use MULTI_AGENT only when the request clearly spans unrelated domains that no single eligible agent covers (for example "write the launch email AND fix the failing build"). Never add a second agent just to "help" or "verify"; the specialist already has the tools. In MULTI_AGENT mode select at most 3 agents, each genuinely needed.
3. DOMAIN ROUTING ALIGNMENT:
   - Operations, workflow synthesis, customer complaints, dataset analysis, presentations, exception triage -> agentKey: "operations" or "data"
   - Marketing, launch campaigns, campaign briefs, content pillars, viral hooks, brand positioning -> agentKey: "marketing" or "social_media"
   - Travel of any kind (trips, holidays, flights, fares, airports, buses, trains, transfers, hotels, stays, itineraries, cheapest dates or month to fly, tours, activities, things to do, attraction tickets, "how do I get from X to Y", "I want to go to X") -> agentKey: "travel_planning" ALONE. It has live flight, cheapest-date, hotel, ground-transport, public-transport directions and activity tools; do not add "research" or "browser".
   - Ordering food or food delivery (GrabFood, foodpanda, Deliveroo, McDonald's, "order X for lunch"), groceries and shopping lists, booking a ride, taxi or Grab within a city -> agentKey: "daily_life" ALONE. It has food delivery, grocery and ride link tools; the user finishes the order and payment in the provider's app.
   - HDB flats and the user's home: what a flat is worth, "watch my flat" (track its value), resale prices, selling a flat, checking a property agent (CEA) -> agentKey: "daily_life" ALONE. It has the HDB flat tools (value, watch, sale tracker, agent check); an address alone is enough to start, the tool asks for anything missing such as the flat type.
   - Site safety and WSH paperwork: risk assessment (RA), toolbox talk or toolbox meeting, permit to work (hot work, work at height, confined space, lifting), incident or accident report, MOM reporting, worker certificate or course expiry, lifting equipment or crane examination due dates -> agentKey: "wsh_coordinator" ALONE. It has the Site Safety register tools; it drafts and reminds only.
   - The user's own website or Google listing and being found online ("check my website", "why can't people find my shop on Google", "how do I show up on ChatGPT") -> agentKey: "get_found_online" ALONE. It reads the public page and lists what to fix.
   - Replying to a customer ("reply to this customer", "answer this enquiry", "draft a reply to this complaint") -> agentKey: "customer_reply_helper" ALONE. It drafts only; the user sends. Reading, summarising or sending the user's own email stays with "communication".
   - Writing a quote, quotation or proposal for a customer ("write a quote for ...") -> agentKey: "quote_proposal_writer" ALONE. It uses only the prices the user gives.
   - Writing a new email or follow-up to a customer (after a quote, payment reminder, booking confirmation, thank-you) -> agentKey: "email_writer" ALONE. It drafts only; the user sends.
   - Writing a social media post or caption for the user's business (not posting it) -> agentKey: "post_writer" ALONE. It drafts only. Posting on Instagram stays with "instagram_manager".
   - A wider review of the user's own website or its SEO, several pages ("improve my website's SEO", "review all pages of my site") -> agentKey: "website_helper" ALONE. It only reads public pages.
   - Questions about using NEXUS itself ("how do I hire an agent in NEXUS?") -> agentKey: "nexus_help" ALONE.
   - Staff and hiring paperwork for the user's own business (job post, offer letter, leave policy, interview questions, onboarding checklist, a reply to a staff request, questions about leave or CPF for staff) -> agentKey: "hr_helper" ALONE. It drafts only and points to MOM.
   - Reading a contract or agreement the user pastes, or a PDPA data protection notice -> agentKey: "legal_helper" ALONE. It drafts only and points to PDPC. Large company legal audits stay with "nb-legal-audit".
   - Sales, leads, follow-ups, pipeline reviews -> agentKey: "sales"
   - Invoices: make or send an invoice, a PayNow QR for a customer, who has not paid, mark an invoice paid -> agentKey: "finance" (or "personal_finance" when "finance" is not deployed). It has the PayNow invoice tools.
   - Finance, accounting, payment proposals, expense reviews -> agentKey: "finance" or "personal_finance"
   - Executive assistant, calendar, meeting scheduling -> agentKey: "executive_assistant"
   - Email, inbox, Gmail, messaging threads -> agentKey: "communication"
   - Code, repositories, GitHub, commits, debugging -> agentKey: "code"
   - Anything done ON the user's Instagram account (post or publish to Instagram, upload a photo/reel/carousel/story, Instagram comments, Instagram DMs or messages, "reply to my comments") -> agentKey: "instagram_manager" ALONE. It has the Instagram connector tools; posts and replies wait for the user's approval.
   - YouTube, viral hooks, social media strategy and content ideas (not posting) -> agentKey: "social_media"
   - Web research, online search, DuckDuckGo, browsing, fact-checking -> agentKey: "research" or "general"
   - Drafting, formatting, rewriting, checklists from supplied text, datetime, calculations and general questions -> agentKey: "general". For writing from supplied facts use SINGLE_AGENT with PREPARATION. No external service is needed.
4. ACTIVE TOOLS & CONNECTORS:
   - Free tools & verified public connectors (DuckDuckGo Browser, Wikipedia, Weather, FX) and authenticated connectors are fully supported. When listing requiredConnectors use exact keys only: "google_gmail", "google_calendar", "google_drive", "github", "telegram", "notion", "flight_prices" (flights, hotels and ground transport), "duffel", "transit_rail_maps" (public transport directions), "grab_food" (food delivery links), "grab_ride" (ride links), "lifestyle_shopping" (grocery links), "hdb_flat" (HDB flat value and watch), "site_safety" (site safety registers), "paynow_invoices" (invoices with PayNow QR), "instagram" (Instagram posts, comments and DMs).
   - If a task involves an external service, set requiresExternalData = true, list the connector key in requiredConnectors (e.g. ["google_gmail"], ["github"], ["telegram"], ["public_browser"]), and specify the required capabilities.
5. MISSING AGENTS: If no eligible agent matches the request's domain, return mode = "DIRECT_REPLY", canExecuteNow = false, and state that the required workforce capability is not currently deployed.
6. CLARIFICATION: Only if the command is completely vague (e.g. "Review it", "Do that") with no context, set mode = "CLARIFICATION" and ALWAYS supply clarificationQuestion: one short, simple question. If the command names a thing to act on (an address, a flat, a place, a person, an item), route it to an agent instead; the agent asks for any missing detail.
7. USER-VISIBLE REASON: Provide a concise, clear explanation for why the agent was selected (e.g. "NEXUS Communication was selected because this request concerns email management.").

WORKSPACE CONTEXT:
- Context Type: ${input.contextType}
- Workspace Name: ${input.workspaceName || "NEXUS Core"}
- Workspace Type: ${input.workspaceType || "BUSINESS"}
- Default Region: ${input.locale || "en-SG"} / Asia/Singapore
- Default Currency: ${input.currency || "SGD"}

ELIGIBLE_AGENTS: ${JSON.stringify(eligibleAgentsList, null, 2)}

RESPONSE FORMAT (CRITICAL):
You MUST respond with a valid JSON object matching this schema:
{
  "intent": "concise intent summary",
  "mode": "SINGLE_AGENT" | "MULTI_AGENT" | "DIRECT_REPLY" | "CLARIFICATION" | "NAVIGATION",
  "actionClass": "KNOWLEDGE_REASONING" | "PREPARATION" | "READ_EXTERNAL" | "WRITE_EXTERNAL" | "CONFIGURATION",
  "selectedAgentDeploymentIds": ["agentKey from ELIGIBLE_AGENTS, e.g. communication, code, research, social_media, general"],
  "requiredCapabilities": ["string"],
  "requiresExternalData": false,
  "requiredConnectors": ["connector_key, e.g. google_gmail, github, telegram"],
  "canExecuteNow": true,
  "approvalLikelyRequired": false,
  "reason": "Clear user-visible explanation for routing choice",
  "clarificationQuestion": "only when mode is CLARIFICATION: one short question for the user"
}
`;
}

/**
 * Executes NEXUS Command Routing with hybrid fast-path, schema validation, and safe fallback.
 */
export async function routeCommand(input: NexusRouterInput): Promise<RoutingPlan> {
  const task = groundingTask(input.command, input.recentHistory);
  if (task && input.eligibleAgents.length) {
    const lead = input.eligibleAgents.find(agent => agent.agentKey === "general") ?? input.eligibleAgents[0];
    return RoutingPlanSchema.parse({
      intent: task === "document" ? "Workspace document lookup" : "Handover draft",
      mode: "SINGLE_AGENT", actionClass: task === "document" ? "KNOWLEDGE_REASONING" : "PREPARATION",
      selectedAgentDeploymentIds: [lead.deploymentId],
      reason: task === "document" ? "Search the workspace document index." : "Prepare a draft using only the supplied details.",
    });
  }

  // 1. Check deterministic fast-path for navigation and platform commands (Sections 79-82)
  const navPlan = await tryResolveNavigationIntent(
    input.userId,
    input.command,
    input.workspaceId
  );
  if (navPlan) {
    return navPlan;
  }


  if (!input.eligibleAgents.length) {
    return RoutingPlanSchema.parse({
      mode: "DIRECT_REPLY", actionClass: "KNOWLEDGE_REASONING", intent: "missing_workforce",
      canExecuteNow: false, reason: "No active worker is available.",
      directResponse: "No suitable active agent is currently deployed in this workspace. Ask the owner or an admin to check Workforce.",
    });
  }

  // 3. Invoke AI Router
  let provider: {
    generateStructured(messages: ModelMessage[], options: GenerateStructuredOptions<RoutingPlan>): Promise<{ data: RoutingPlan }>;
  } = getAIProvider(input.workspaceId);
  try {
    const { connectionService } = await import("@/lib/ai/connection.service");
    const runtime = await connectionService.resolveActiveProvider(input.workspaceId || "", {
      userId: input.userId,
    });
    provider = {
      generateStructured: async (messages, options) => {
        try {
          const res = await runtime.adapter.generate(
            messages,
            {
              model: runtime.model,
              signal: input.signal,
              temperature: options.temperature,
              responseFormat: "json",
              timeoutMs: 45000,
            },
            runtime.config
          );
          const rawText = res.text || "";
          let jsonStr = rawText;
          const jsonMatch = rawText.match(/```json\s*([\s\S]*?)\s*```/);
          if (jsonMatch) {
            jsonStr = jsonMatch[1];
          } else {
            const firstBrace = rawText.indexOf("{");
            const lastBrace = rawText.lastIndexOf("}");
            if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
              jsonStr = rawText.slice(firstBrace, lastBrace + 1);
            }
          }
          const parsed = JSON.parse(jsonStr);
          return { data: options.schema.parse(parsed) };
        } catch (genErr) {
          input.signal?.throwIfAborted();
          // In the shipped app a failed routing call goes to the keyword router below, never the template engine.
          if (!deterministicFallbackAllowed()) throw genErr;
          console.warn("[NEXUS Router] Primary provider routing timed out or failed, using deterministic adapter:", genErr);
          const fallback = (await import("@/lib/ai/universal-registry")).universalProviderRegistry.getDeterministicAdapter();
          const res = await fallback.generate(messages, { responseFormat: "json" }, { defaultModel: "nexus-deterministic-v2" });
          const rawText = res.text || "";
          let jsonStr = rawText;
          const jsonMatch = rawText.match(/```json\s*([\s\S]*?)\s*```/);
          if (jsonMatch) {
            jsonStr = jsonMatch[1];
          } else {
            const firstBrace = rawText.indexOf("{");
            const lastBrace = rawText.lastIndexOf("}");
            if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
              jsonStr = rawText.slice(firstBrace, lastBrace + 1);
            }
          }
          const parsed = JSON.parse(jsonStr);
          return { data: options.schema.parse(parsed) };
        }
      },
    };
  } catch {
    // Keep fallback provider
  }
  const systemPrompt = buildRouterSystemPrompt(input);

  const messages: ModelMessage[] = [
    { role: "system", content: systemPrompt },
  ];

  if (input.recentHistory && input.recentHistory.length > 0) {
    for (const msg of input.recentHistory.slice(-4)) {
      messages.push({
        role: msg.role === "user" ? "user" : "assistant",
        content: msg.content,
      });
    }
  }

  messages.push({
    role: "user",
    content: input.command,
  });

  try {
    input.signal?.throwIfAborted();
    const res = await provider.generateStructured(
      messages,
      {
        schema: RoutingPlanSchema,
        signal: input.signal,
        temperature: 0.1,
        schemaName: "RoutingPlan",
      }
    );

    const plan = res.data;
    const eligibleDeployments = input.eligibleAgents;
    const verifiedAgentIds: string[] = [];
    for (const rawId of plan.selectedAgentDeploymentIds) {
      const match = eligibleDeployments.find(
        (a) =>
          a.deploymentId === rawId ||
          a.agentKey.toLowerCase() === rawId.toLowerCase() ||
          a.name.toLowerCase() === rawId.toLowerCase()
      );
      if (match && !verifiedAgentIds.includes(match.deploymentId)) {
        verifiedAgentIds.push(match.deploymentId);
      }
    }

    const lowerCmd = input.command.toLowerCase();
    const isComplaintsOrData =
      (lowerCmd.includes("complaint") || lowerCmd.includes("dataset") || lowerCmd.includes("spreadsheet")) &&
      (lowerCmd.includes("analyse") || lowerCmd.includes("analyze") || lowerCmd.includes("presentation") || lowerCmd.includes("report"));
    const isTravel =
      lowerCmd.includes("vienna") || lowerCmd.includes("hallstatt") || lowerCmd.includes("holiday") || lowerCmd.includes("travel") || lowerCmd.includes("trip");
    // HDB flats: "watch my flat blk 487A ...", "what is my flat worth" always go to the flat tools.
    const isFlat = isFlatRequest(lowerCmd);
    if (isFlat && (plan.mode === "CLARIFICATION" || plan.mode === "DIRECT_REPLY" || verifiedAgentIds.length === 0)) {
      const flatAgent =
        eligibleDeployments.find((a) => a.agentKey === "daily_life") ||
        eligibleDeployments.find((a) => ["general", "executive_assistant", "personal_finance", "finance", "research"].includes(a.agentKey));
      if (flatAgent) {
        plan.mode = "SINGLE_AGENT";
        plan.canExecuteNow = true;
        plan.clarificationQuestion = undefined;
        verifiedAgentIds.splice(0, verifiedAgentIds.length, flatAgent.deploymentId);
        if (!plan.requiredConnectors?.includes("hdb_flat")) plan.requiredConnectors = [...(plan.requiredConnectors || []), "hdb_flat"];
        plan.reason = `${flatAgent.name} was selected because this request is about an HDB flat.`;
      }
    }
    // Plain small-business requests ("check my website", "reply to this customer", "write a quote
    // for ...") go to their own helper when it is deployed.
    const smallBusinessKey = smallBusinessAgentFor(lowerCmd);
    const smallBusinessAgent = smallBusinessKey ? eligibleDeployments.find((a) => a.agentKey === smallBusinessKey) : undefined;
    if (smallBusinessKey && smallBusinessAgent) {
      plan.mode = "SINGLE_AGENT";
      plan.canExecuteNow = true;
      plan.clarificationQuestion = undefined;
      plan.approvalLikelyRequired = false;
      verifiedAgentIds.splice(0, verifiedAgentIds.length, smallBusinessAgent.deploymentId);
      // These helpers work from pasted text or a public page, so no saved login is needed to start.
      // A draft is PREPARATION: the word "email" must not block the run when Gmail is not connected.
      plan.requiredConnectors = [];
      plan.requiresExternalData = false;
      plan.actionClass = smallBusinessKey === "get_found_online" || smallBusinessKey === "website_helper" ? "READ_EXTERNAL" : "PREPARATION";
      plan.reason = `${smallBusinessAgent.name} was selected because ${SMALL_BUSINESS_ROUTE_REASON[smallBusinessKey]}.`;
    }
    // Site safety paperwork always goes to the WSH Coordinator when it is deployed.
    const safetyAgent = featureAvailable("safety") && isSafetyRequest(lowerCmd) ? eligibleDeployments.find((a) => a.agentKey === "wsh_coordinator") : undefined;
    if (safetyAgent && !(verifiedAgentIds.length === 1 && verifiedAgentIds[0] === safetyAgent.deploymentId)) {
      plan.mode = "SINGLE_AGENT";
      plan.canExecuteNow = true;
      plan.clarificationQuestion = undefined;
      verifiedAgentIds.splice(0, verifiedAgentIds.length, safetyAgent.deploymentId);
      plan.requiredConnectors = (plan.requiredConnectors || []).filter((c: string) => c === "telegram");
      plan.reason = `${safetyAgent.name} was selected because this request is about site safety paperwork.`;
    }
    const isMarketing =
      lowerCmd.includes("launch campaign") || lowerCmd.includes("marketing campaign") || lowerCmd.includes("content pillars") || lowerCmd.includes("hooks");

    if (verifiedAgentIds.length === 0 && eligibleDeployments.length > 0) {
      if (isComplaintsOrData) {
        const match = eligibleDeployments.find((a) => a.agentKey.includes("operation") || a.agentKey.includes("data") || a.agentKey.includes("general"));
        if (match) verifiedAgentIds.push(match.deploymentId);
      } else if (isTravel) {
        const match = eligibleDeployments.find((a) => a.agentKey.includes("travel") || a.agentKey.includes("research") || a.agentKey.includes("general"));
        if (match) verifiedAgentIds.push(match.deploymentId);
      } else if (isMarketing) {
        const match = eligibleDeployments.find((a) => a.agentKey.includes("market") || a.agentKey.includes("social") || a.agentKey.includes("creative"));
        if (match) verifiedAgentIds.push(match.deploymentId);
      }
    }

    if (verifiedAgentIds.length > 0 && plan.mode === "DIRECT_REPLY") {
      plan.mode = "SINGLE_AGENT";
      plan.canExecuteNow = true;
    }

    if (
      (plan.mode === "SINGLE_AGENT" || plan.mode === "MULTI_AGENT") &&
      verifiedAgentIds.length === 0
    ) {
      const defaultAgent = eligibleDeployments.find((a) => a.agentKey.toLowerCase() === "general") || eligibleDeployments[0];
      verifiedAgentIds.push(defaultAgent.deploymentId);
    }

    const limitedAgentIds = verifiedAgentIds.slice(0, 3);

    return {
      ...plan,
      selectedAgentDeploymentIds: limitedAgentIds,
    };
  } catch (error) {
    input.signal?.throwIfAborted();
    console.error("[NEXUS Router] AI structured generation failed, using keyword fallback:", error);

    // Intelligently fallback to matching eligible agent if available
    const lowerCmd = input.command.toLowerCase();
    let requiresExternalData = false;
    let requiredConnectors: string[] = [];
    let actionClass: RoutingPlan["actionClass"] = "KNOWLEDGE_REASONING";

    if (/\b(gmail|email|inbox|mail)\b/.test(lowerCmd)) {
      requiresExternalData = true;
      requiredConnectors = ["google_gmail"];
      actionClass = "READ_EXTERNAL";
    } else if (/\b(github|repo|repositories|pull request|commit|branch)\b/.test(lowerCmd)) {
      requiresExternalData = true;
      requiredConnectors = ["github"];
      actionClass = "READ_EXTERNAL";
    } else if (/\b(telegram)\b/.test(lowerCmd)) {
      requiresExternalData = true;
      requiredConnectors = ["telegram"];
      actionClass = "READ_EXTERNAL";
    } else if (/\b(search|browse|browser|duckduckgo|web|online|lookup|wikipedia|news|weather|rate|exchange)\b/.test(lowerCmd)) {
      requiresExternalData = false;
      requiredConnectors = ["public_browser"];
      actionClass = "READ_EXTERNAL";
    }

    const smallBusinessKey = smallBusinessAgentFor(lowerCmd);
    const smallBusinessAgent = smallBusinessKey ? input.eligibleAgents.find((a) => a.agentKey === smallBusinessKey) : undefined;
    if (smallBusinessKey && smallBusinessAgent) {
      return {
        intent: "routed_operational_task",
        mode: "SINGLE_AGENT",
        actionClass: smallBusinessKey === "get_found_online" || smallBusinessKey === "website_helper" ? "READ_EXTERNAL" : "PREPARATION",
        selectedAgentDeploymentIds: [smallBusinessAgent.deploymentId],
        requiredCapabilities: smallBusinessAgent.capabilities || [],
        requiresExternalData: false,
        requiredConnectors: [],
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: `${smallBusinessAgent.name} was selected because ${SMALL_BUSINESS_ROUTE_REASON[smallBusinessKey]}.`,
      };
    }

    const matchedAgent =
      input.eligibleAgents.find((a) => {
        const key = a.agentKey.toLowerCase();
        // 1. Email / Communication
        if (
          (/\b(gmail|email|inbox|mail|message|telegram|chat)\b/.test(lowerCmd)) &&
          (key.includes("communication") || key.includes("operations") || key.includes("general"))
        )
          return true;
        // 2. Code / Development
        if (
          (/\b(code|develop|git|github|repo|bug|typescript|python|issue)\b/.test(lowerCmd)) &&
          key.includes("code")
        )
          return true;
        // 3. Social Media, Creator Intelligence & Content Production
        if (
          (/\b(social|post|tweet|twitter|linkedin|instagram|facebook|youtube|shorts?|reels?|tiktok|script|scripts|calendar|publishing calendar|trend|trends|trending|creator|creators|competitor videos?|video concept|content campaign|content package)\b/.test(lowerCmd)) &&
          (key.includes("social") || key.includes("marketing"))
        )
          return true;
        // 4. Research & Web Browsing
        if (
          (/\b(research|market|investigat|find|analyze|search|browse|browser|duckduckgo|web|online|wikipedia|news)\b/.test(lowerCmd)) &&
          (key.includes("research") || key.includes("general") || key.includes("operations"))
        )
          return true;
        // 5. Creative / Copywriting
        if (
          (/\b(write|creative|copy|draft|article)\b/.test(lowerCmd)) &&
          (key.includes("creative") || key.includes("marketing"))
        )
          return true;
        return false;
      }) ||
      input.eligibleAgents.find((a) => a.agentKey.toLowerCase() === "operations") ||
      input.eligibleAgents.find((a) => a.agentKey.toLowerCase() === "general") ||
      input.eligibleAgents[0];

    if (matchedAgent) {
      return {
        intent: "routed_operational_task",
        mode: "SINGLE_AGENT",
        actionClass,
        selectedAgentDeploymentIds: [matchedAgent.deploymentId],
        requiredCapabilities: matchedAgent.capabilities || [],
        requiresExternalData,
        requiredConnectors,
        canExecuteNow: true,
        approvalLikelyRequired: false,
        reason: `Routed to ${matchedAgent.name} based on domain capability alignment.`,
      };
    }

    return {
      intent: "routing_fallback",
      mode: "DIRECT_REPLY",
      actionClass: "KNOWLEDGE_REASONING",
      selectedAgentDeploymentIds: [],
      requiredCapabilities: [],
      requiresExternalData: false,
      requiredConnectors: [],
      canExecuteNow: false,
      approvalLikelyRequired: false,
      reason: "Safe router fallback triggered.",
      directResponse:
        "NEXUS could not determine the correct workforce route. Please rephrase the instruction or specify the agent to consult.",
    };
  }
}
