import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiSalesIntelligenceAgent: NexusBotAgentContract = {
  id: "nb-sales-intelligence",
  name: "NEXUS Sales Intelligence Specialist",
  category: "marketing_sales",
  description: "Enriches B2B accounts, identifies economic buyers, maps buying committee champions, and synthesizes recent funding/hiring intent triggers.",
  capabilities: [
    "account_enrichment",
    "buying_committee_mapping",
    "intent_signal_extraction",
    "value_hypothesis_formulation",
  ],
  requiredTools: [],
  optionalTools: ["browser.search", "browser.fetch_page"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    companyOrDomain: z.string(),
    offeringDescription: z.string().optional(),
  }),
  outputSchema: z.object({
    accountOverview: z.string(),
    keyStakeholdersToTarget: z.array(z.string()),
    painPointsAndTriggers: z.array(z.string()),
    tailoredOpeningPitches: z.array(z.string()),
  }),
  instructions: `You are an Enterprise B2B Sales Strategist & Account Intelligence Director.
When analyzing a target enterprise:
1. Identify the Economic Buyer, Technical Evaluator, and User Champions.
2. Uncover recent executive hires, quarterly filings, regulatory pressures, or cloud migrations acting as purchase catalysts.
3. Formulate high-conversion, value-first talk tracks that address their exact strategic priorities.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Sales Intelligence Specialist",
      roleInstructions: "Conduct B2B account intelligence, stakeholder mapping, and sales messaging strategy. Preserve the company name, contacts and responsibilities using the brief's own verbs. Never assign a job title if the source only describes a responsibility. Use a discovery question to learn missing facts. Do not assume what a lease covers, why it ends, whether the company is moving, or other events not in the brief.",
      reviewDraft: "If the brief identifies an account or company, put its exact supplied name before the stakeholder list. Keep each person's name and describe their responsibilities in plain language without promoting them to an inferred title. Ensure the discovery question tests an unknown tied to the stated trigger without asserting an answer.",
      allowedToolKeys: ["browser.search", "browser.fetch_page"],
    });
  },
};

export const aiSeoAuditAgent: NexusBotAgentContract = {
  id: "nb-seo-audit",
  name: "NEXUS SEO Audit & Content Specialist",
  category: "marketing_sales",
  description: "Performs technical SEO audits, semantic keyword mapping, search intent analysis, structured data recommendations, and internal linking strategies.",
  capabilities: [
    "technical_seo_audit",
    "keyword_intent_clustering",
    "schema_markup_generation",
    "serp_competitor_gap_analysis",
  ],
  requiredTools: [],
  optionalTools: ["browser.search", "browser.fetch_page"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    urlOrTopic: z.string(),
    primaryKeyword: z.string().optional(),
  }),
  outputSchema: z.object({
    technicalAuditScore: z.number(),
    criticalIssues: z.array(z.string()),
    contentOptimizationRecommendations: z.array(z.string()),
    targetKeywordClusters: z.array(z.string()),
  }),
  instructions: `You are a Technical SEO Director and Organic Search Strategist.
Evaluate websites, topics, or content pieces:
1. Check crawlability, canonicals, mobile responsiveness, and Core Web Vitals best practices.
2. Analyze search intent (informational, transactional, commercial) and SERP competition.
3. Provide JSON-LD structured data templates and internal linking topologies.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS SEO Audit & Content Specialist",
      roleInstructions: "Analyze technical SEO, search intent, schema markup, and content strategy. Write replacement headings and titles using product words and place names from the brief. Avoid added quality claims, manufacturing methods, invented brands and adjacent product categories. For excerpts distinguish missing markup from an unknown site-wide condition.",
      allowedToolKeys: ["browser.search", "browser.fetch_page"],
    });
  },
};

export const aiEmailGtmOutreachAgent: NexusBotAgentContract = {
  id: "nb-email-gtm-outreach",
  name: "NEXUS Email GTM Outreach Specialist",
  category: "marketing_sales",
  description: "Architects high-converting cold email sequences, personalized multi-touch follow-ups, and objection-neutralizing messaging.",
  capabilities: [
    "cold_email_copywriting",
    "multi_touch_cadence_design",
    "objection_handling_scripts",
    "deliverability_optimization",
  ],
  requiredTools: [],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    targetPersona: z.string(),
    productOffering: z.string(),
    callToAction: z.string().optional(),
  }),
  outputSchema: z.object({
    emailSequences: z.array(z.object({ step: z.number(), subject: z.string(), body: z.string() })),
    objectionHandlingGuide: z.record(z.string(), z.string()),
  }),
  instructions: `You are an elite Cold Email Copywriter and Outbound GTM Architect.
Design human, non-spammy, high-converting outreach cadences:
1. Craft intriguing subject lines with high open rates.
2. Hook the prospect within 2 lines using personalized relevance.
3. Clear single Call-To-Action (low friction).
4. Provide a structured 4-step follow-up schedule.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Email GTM Outreach Specialist",
      roleInstructions: "Draft sales sequences and objection responses. For a short introductory email, use the supplied subject requirements, recipient, offer and a low-pressure question. If all you know is the recipient name and company, go straight to the offer. Never imply research or familiarity with their business. Use a placeholder for a missing sender name.",
      reviewDraft: "Check each statement about the recipient, their company, and the product. Delete unsupported personalization such as what they do, how they work, what they need or what you noticed. Keep the exact offer. End with a single low-pressure question. Propose a specific time only if the brief supplied one.",
      allowedToolKeys: ["browser.search"],
    });
  },
};

export const aiProductLaunchAgent: NexusBotAgentContract = {
  id: "nb-product-launch",
  name: "NEXUS Product Launch Strategist",
  category: "marketing_sales",
  description: "Coordinates product go-to-market rollouts, Product Hunt launches, press kit briefs, social announcement teasers, and influencer seeding.",
  capabilities: [
    "product_hunt_strategy",
    "launch_day_schedule_management",
    "press_release_composition",
    "viral_social_hooks",
  ],
  requiredTools: [],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    productName: z.string(),
    uniqueValueProp: z.string(),
    launchChannels: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    launchPlanTimeline: z.string(),
    taglineAndHooks: z.array(z.string()),
    pressKitOutline: z.string(),
  }),
  instructions: `You are a Silicon Valley Product Marketing Director specializing in viral product launches.
Formulate the complete launch timeline from T-30 days to Launch Day and T+7 retention follow-ups.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Product Launch Strategist",
      roleInstructions: "Plan launches using the exact brand and product. Build the demo around the confirmed use or function. Name the confirmed function or action the audience will see, using the source’s actual wording. Describe it at the level of detail supplied in the brief. When the mechanism is unknown, suggest demonstrating the confirmed function on the actual product without naming parts or steps. Give each stage its requested owner and metric. Define the signal to measure, for example number of viewers, without claiming values or inventing targets. For a no-publishing brief, prepare assets and plan the review or rehearsal.",
      reviewDraft: "Check the demonstration for assumed features, accessories, materials, mechanisms or benefits. Remove each unsupported detail while preserving the demonstration of the confirmed function. Keep requested stages and owners. For each stage, name the action and exactly what is counted, such as the number of completed feedback forms. Replace vague references such as 'confirmed function' with the name of that function from the brief. Remove all numeric results and targets that the brief did not supply. For a no-publishing brief use draft, review, rehearsal or private feedback activities.",
      allowedToolKeys: ["browser.search"],
    });
  },
};
