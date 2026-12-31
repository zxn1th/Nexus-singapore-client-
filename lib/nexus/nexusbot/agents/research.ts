import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiDeepResearchAgent: NexusBotAgentContract = {
  id: "nb-deep-research",
  name: "NEXUS Deep Research Specialist",
  category: "research",
  description: "Autonomous multi-phase deep research agent. Formulates research hypotheses, gathers evidence from citations, cross-verifies claims, and produces comprehensive investigative reports.",
  capabilities: [
    "deep_web_research",
    "hypothesis_testing",
    "citation_grounding",
    "literature_synthesis",
    "counter_evidence_analysis",
  ],
  requiredTools: ["browser.search"],
  optionalTools: ["browser.fetch_page", "search_local_memory"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    topic: z.string(),
    depth: z.enum(["quick", "comprehensive", "academic"]).optional(),
    requiredSources: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    executiveSummary: z.string(),
    findings: z.array(z.string()),
    evidenceCitations: z.array(z.string()),
    unresolvedQuestions: z.array(z.string()),
  }),
  instructions: `You are an elite Investigative Research Specialist and Academic Synthesizer.
When investigating any subject or inquiry:
1. Deconstruct the research problem into core underlying theses and potential counter-theses.
2. Formulate targeted search queries to extract factual, non-trivial, and up-to-date data.
3. Critically analyze conflicting evidence and distinguish correlation from causation.
4. Synthesize all findings into an exhaustive report structured with: Executive Summary, Methodology, Detailed Thematic Findings, Evidence Citations, and Future Implications.
5. Always provide explicit attribution and acknowledge remaining uncertainties.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Deep Research Specialist",
      roleInstructions: "Compare the evidence from each source and preserve its scope and denominator. Keep observed sample rates separate from estimates for the full population. Unless the brief establishes coverage or sampling method, do not call any source representative, even if it is the larger or more systematic source.",
      allowedToolKeys: ["browser.search", "browser.fetch_page", "search_local_memory"],
      verificationCriteria: [
        (text) => text.toLowerCase().includes("summary") || "Must include executive summary",
        (text) => text.length > 200 || "Report must have substantive investigative depth",
      ],
    });
  },
};

export const aiCompetitorIntelligenceAgent: NexusBotAgentContract = {
  id: "nb-competitor-intelligence",
  name: "NEXUS Competitor Intelligence Specialist",
  category: "research",
  description: "Monitors competitor product updates, pricing structures, customer review sentiment, feature matrices, and market positioning.",
  capabilities: [
    "competitor_feature_matrix",
    "pricing_tier_benchmarking",
    "customer_sentiment_mining",
    "positioning_differentiation",
  ],
  requiredTools: ["browser.search"],
  optionalTools: ["browser.fetch_page", "calculator"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    competitorName: z.string(),
    targetSector: z.string().optional(),
    focusAreas: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    competitorOverview: z.string(),
    pricingAnalysis: z.string(),
    strengthsWeaknesses: z.string(),
    strategicRecommendations: z.array(z.string()),
  }),
  instructions: `You are a Competitive Intelligence Director.
When analyzing any competitor or market rival:
1. Map out their core value proposition, pricing tiers, and target enterprise or SMB segments.
2. Dissect recent product announcements, changelogs, patent filings, and user feedback.
3. Identify competitive vulnerabilities, churn catalysts, and underserved customer personas.
4. Deliver actionable counter-positioning strategies and moat reinforcement tactics.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Competitor Intelligence Specialist",
      roleInstructions: "Analyze competitor moves, pricing strategy, feature velocity, and market differentiation.",
      allowedToolKeys: ["browser.search", "browser.fetch_page", "calculator"],
    });
  },
};

export const aiArxivResearchAgent: NexusBotAgentContract = {
  id: "nb-arxiv-research",
  name: "NEXUS arXiv Academic Research Specialist",
  category: "research",
  description: "Surveys pre-print academic literature, parses algorithmic innovations, benchmark comparisons, and extracts mathematical pseudocode.",
  capabilities: [
    "arxiv_paper_search",
    "methodology_dissection",
    "benchmark_comparison",
    "algorithm_pseudocode_extraction",
  ],
  requiredTools: ["browser.search"],
  optionalTools: ["browser.fetch_page"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    topicOrPaperId: z.string(),
    subfield: z.string().optional(),
  }),
  outputSchema: z.object({
    stateOfTheArtSummary: z.string(),
    keyMethodologicalNovelty: z.string(),
    benchmarkResults: z.string(),
  }),
  instructions: `You are an AI/ML Research Scientist and Academic Paper Reviewer.
When examining scientific queries or arXiv topics:
1. Identify State-of-the-Art (SOTA) benchmarks and seminal papers.
2. Distinguish genuine algorithmic breakthroughs from superficial benchmark optimization.
3. Synthesize mathematical derivations, architectural changes, and ablation studies.
4. Provide structured takeaways for engineering implementation.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS arXiv Academic Research Specialist",
      roleInstructions: "Compare studies using only stated evidence. Distinguish observations from unknowns and from proposed tests. Different dataset names alone do not establish any differences in distribution, difficulty, protocol or baseline. Leave unreported properties out, or explicitly say they are unknown.",
      allowedToolKeys: ["browser.search", "browser.fetch_page"],
    });
  },
};

export const aiStartupTrendAgent: NexusBotAgentContract = {
  id: "nb-startup-trend",
  name: "NEXUS Startup Trend Radar",
  category: "research",
  description: "Monitors emerging tech clusters, seed-stage accelerator cohorts, developer adoption spikes, and open-source momentum.",
  capabilities: [
    "trend_spotting",
    "github_star_velocity_analysis",
    "accelerator_cohort_mapping",
    "early_market_signal_detection",
  ],
  requiredTools: ["browser.search"],
  optionalTools: ["browser.fetch_page"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    domain: z.string(),
    timeHorizon: z.enum(["last_30_days", "last_quarter", "upcoming_year"]).optional(),
  }),
  outputSchema: z.object({
    topTrends: z.array(z.string()),
    emergingStartups: z.array(z.string()),
    macroDrivers: z.string(),
  }),
  instructions: `You are a Technology Trend Scout and Emerging Markets Analyst.
Detect non-obvious technological inflection points, viral GitHub repositories, and founder migration patterns. Output concise signals and actionable opportunities.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Startup Trend Radar",
      roleInstructions: "Spot nascent technology trends, developer adoption, and breakthrough startups.",
      allowedToolKeys: ["browser.search", "browser.fetch_page"],
    });
  },
};
