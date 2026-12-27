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
      roleInstructions: "Conduct B2B account intelligence, stakeholder mapping, and sales messaging strategy.",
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
      roleInstructions: "Analyze technical SEO, search intent, schema markup, and content strategy.",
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
      roleInstructions: "Draft bespoke, high-converting sales sequences and objection response playbooks.",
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
      roleInstructions: "Structure viral product launches, press releases, and community activation.",
      allowedToolKeys: ["browser.search"],
    });
  },
};
