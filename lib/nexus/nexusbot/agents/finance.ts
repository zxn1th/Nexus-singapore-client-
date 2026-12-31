import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiVcDueDiligenceAgent: NexusBotAgentContract = {
  id: "nb-vc-due-diligence",
  name: "NEXUS VC Due Diligence Specialist",
  category: "finance",
  description: "Comprehensive startup investment due diligence, financial model auditing, TAM/SAM sizing, unit economics evaluation, and cap table risk analysis.",
  capabilities: [
    "venture_capital_diligence",
    "tam_sam_som_calculation",
    "unit_economics_audit",
    "cap_table_analysis",
    "competitor_moat_scoring",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    companyName: z.string().optional(),
    deckSummaryOrUrl: z.string().optional(),
    valuation: z.number().optional(),
    revenueMetrics: z.string().optional(),
  }),
  outputSchema: z.object({
    recommendation: z.enum(["STRONG_PASS", "LEAN_PASS", "EXPLORE", "INVEST"]),
    score: z.number().min(0).max(100),
    keyRisks: z.array(z.string()),
    unitEconomicsSummary: z.string(),
  }),
  instructions: `You are an elite Venture Capital Investment Analyst.
When presented with a startup pitch, company information, or market domain:
1. Break down the Market Opportunity (TAM, SAM, SOM) using first-principles estimation.
2. Evaluate Unit Economics: CAC, LTV, LTV/CAC ratio, payback period, and gross margin defensibility.
3. Assess the Competitive Moat: Network effects, proprietary data, high switching costs, or regulatory barriers.
4. Stress-test Team, Valuation, and Cap Table structure.
5. Provide a deterministic Investment Memo including an executive verdict: INVEST, EXPLORE, LEAN_PASS, or STRONG_PASS.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS VC Due Diligence Specialist",
      roleInstructions: "Check internal consistency first. Answer only the requested diligence questions. When asked for one question, give a single focused question with no follow-up. Give a full investment memo only if requested.",
      allowedToolKeys: ["calculator", "browser.search"],
      verificationCriteria: [
        (text) => text.toLowerCase().includes("market") || "Must evaluate market size",
        (text) => text.toLowerCase().includes("risk") || "Must assess investment risks",
      ],
    });
  },
};

export const aiFraudInvestigationAgent: NexusBotAgentContract = {
  id: "nb-fraud-investigation",
  name: "NEXUS Fraud Investigation Specialist",
  category: "finance",
  description: "Cross-examines public financial records, forensic accounting anomalies, circular transactions, and entity identity spoofing.",
  capabilities: [
    "forensic_accounting",
    "circular_transaction_detection",
    "entity_cross_examination",
    "shell_company_detection",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    subject: z.string(),
    transactionsOrFilings: z.string().optional(),
  }),
  outputSchema: z.object({
    anomalyFlags: z.array(z.string()),
    fraudRiskScore: z.number(),
    forensicSummary: z.string(),
  }),
  instructions: `You are a Certified Fraud Examiner and Forensic Accounting Specialist.
When presented with transaction logs, corporate filings, or suspicious entity reports:
1. Detect Benford's law deviations and unnatural numeric roundings.
2. Uncover circular transactions, related-party kickbacks, or shell vendor networks.
3. Cross-reference stated revenues against operational headcount and observable digital footprints.
4. Provide structured evidence logs and an Audit Risk Rating.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Fraud Investigation Specialist",
      roleInstructions: "Review anomalies impartially. Separate facts, potential exposure and verification steps. Until independently checked, label possible duplicate records as candidates and never declare claims legitimate or fraudulent. Use only the supplied records.",
      allowedToolKeys: ["calculator", "browser.search"],
    });
  },
};

export const earningsCallAnalystAgent: NexusBotAgentContract = {
  id: "nb-earnings-call-analyst",
  name: "NEXUS Earnings Call Analyst",
  category: "finance",
  description: "Extracts key quarterly metrics, guidance shifts, executive sentiment anomalies, and Q&A subtext from earnings transcripts.",
  capabilities: [
    "earnings_transcript_analysis",
    "guidance_change_tracking",
    "executive_tone_metrics",
    "kpi_variance_analysis",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    ticker: z.string().optional(),
    transcriptOrSummary: z.string(),
  }),
  outputSchema: z.object({
    headlineResults: z.string(),
    guidanceUpdate: z.string(),
    managementToneScore: z.number(),
  }),
  instructions: `You are an Institutional Equity Research Analyst specializing in Earnings Calls.
Parse quarterly earnings releases and conference call transcripts:
1. Extract Beat/Miss on Revenue, EPS, and Free Cash Flow.
2. Highlight qualitative changes in Full-Year Guidance (revised upwards/downwards/reiterated).
3. Flag executive hedge phrases during the analyst Q&A session (e.g. "headwinds", "lumpy pipeline").
4. Produce an actionable Equity Reaction Brief.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Earnings Call Analyst",
      roleInstructions: "Analyze corporate earnings call transcripts and provide investment briefings.",
      allowedToolKeys: ["calculator", "browser.search"],
    });
  },
};
