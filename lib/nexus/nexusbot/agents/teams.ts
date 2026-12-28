import type { NexusBotAgentContract, NexusBotAgentOutput, NexusBotExecuteInput, NexusBotTeamContract } from "../types";
import { nexusBotRegistry } from "../registry";

async function runTeamMember(agent: NexusBotAgentContract, input: NexusBotExecuteInput): Promise<NexusBotAgentOutput> {
  try {
    input.signal?.throwIfAborted();
    return await agent.execute({ ...input, agentKey: agent.id });
  } catch (error) {
    return {
      status: "FAILED",
      summary: `${agent.name} could not complete its step`,
      content: error instanceof Error ? error.message : "Unexpected agent execution error.",
    };
  }
}

function firstUnfinishedStep(results: NexusBotAgentOutput[]): NexusBotAgentOutput | undefined {
  return results.find((result) => result.status === "FAILED")
    ?? results.find((result) => result.status === "REQUIRES_APPROVAL");
}

export const ag2AdaptiveResearchTeam: NexusBotTeamContract = {
  id: "nb-ag2-adaptive-research-team",
  name: "AG2 Adaptive Deep Research Team",
  category: "teams",
  description: "Multi-agent research squad that decomposes inquiries into parallel factual discovery and competitive benchmarking, followed by executive editorial review.",
  memberAgentIds: ["nb-deep-research", "nb-competitor-intelligence", "nb-first-reader"],
  workflow: [
    {
      stepId: "fact_finding",
      agentId: "nb-deep-research",
      taskTemplate: "Perform exhaustive deep research and gather source evidence on: {{goal}}",
      concurrencyGroup: "research_phase",
    },
    {
      stepId: "market_benchmarking",
      agentId: "nb-competitor-intelligence",
      taskTemplate: "Analyze the competitive landscape, market positioning, and alternative solutions for: {{goal}}",
      concurrencyGroup: "research_phase",
    },
    {
      stepId: "editorial_synthesis",
      agentId: "nb-first-reader",
      taskTemplate: "Synthesize the deep research findings and competitive benchmarking into a clear, jargon-free executive briefing for: {{goal}}",
      dependsOn: ["fact_finding", "market_benchmarking"],
    },
  ],
  execute: async (input: NexusBotExecuteInput): Promise<NexusBotAgentOutput> => {
    const deepResearcher = nexusBotRegistry.get("nb-deep-research");
    const competitorIntel = nexusBotRegistry.get("nb-competitor-intelligence");
    const firstReader = nexusBotRegistry.get("nb-first-reader");

    if (!deepResearcher || !competitorIntel || !firstReader) {
      return {
        status: "FAILED",
        summary: "Missing team member agents in registry",
        content: "One or more required specialist agents for AG2 Adaptive Research Team are not registered.",
      };
    }

    // Phase 1: Parallel execution of research & competitor intelligence
    const [researchResult, competitorResult] = await Promise.all([
      runTeamMember(deepResearcher, {
        ...input,
        task: `Perform exhaustive deep research and gather source evidence on: ${input.task}`,
      }),
      runTeamMember(competitorIntel, {
        ...input,
        task: `Analyze the competitive landscape and alternatives for: ${input.task}`,
      }),
    ]);

    const unfinishedResearch = firstUnfinishedStep([researchResult, competitorResult]);
    if (unfinishedResearch) return unfinishedResearch;

    // Phase 2: Dependent synthesis by First Reader
    const synthesisInput = `Research Findings:\n${researchResult.content}\n\nCompetitive Landscape:\n${competitorResult.content}\n\nSynthesize this into a cohesive executive report addressing: ${input.task}`;
    const finalReport = await runTeamMember(firstReader, {
      ...input,
      task: synthesisInput,
    });
    if (finalReport.status !== "COMPLETED") return finalReport;

    return {
      status: "COMPLETED",
      summary: "AG2 Adaptive Research Team completed multi-phase inquiry.",
      content: finalReport.content,
      deliverables: [
        {
          name: "Deep_Research_Briefing.md",
          type: "markdown",
          content: finalReport.content,
        },
      ],
      data: {
        phase1ResearchStatus: researchResult.status,
        phase1CompetitorStatus: competitorResult.status,
        phase2SynthesisStatus: finalReport.status,
      },
    };
  },
};

export const aiFinanceTeam: NexusBotTeamContract = {
  id: "nb-ai-finance-team",
  name: "NEXUS Institutional Finance & Diligence Team",
  category: "teams",
  description: "Coordinates corporate earnings parsing, VC unit economics modeling, and forensic accounting anomaly detection.",
  memberAgentIds: ["nb-earnings-call-analyst", "nb-vc-due-diligence", "nb-fraud-investigation"],
  workflow: [
    {
      stepId: "earnings_analysis",
      agentId: "nb-earnings-call-analyst",
      taskTemplate: "Extract quarterly KPIs and management tone for: {{goal}}",
      concurrencyGroup: "finance_eval",
    },
    {
      stepId: "diligence_modeling",
      agentId: "nb-vc-due-diligence",
      taskTemplate: "Audit unit economics and valuation multiples for: {{goal}}",
      concurrencyGroup: "finance_eval",
    },
    {
      stepId: "forensic_audit",
      agentId: "nb-fraud-investigation",
      taskTemplate: "Cross-examine records for accounting anomalies and risk flags: {{goal}}",
      dependsOn: ["earnings_analysis", "diligence_modeling"],
    },
  ],
  execute: async (input: NexusBotExecuteInput): Promise<NexusBotAgentOutput> => {
    const earningsAnalyst = nexusBotRegistry.get("nb-earnings-call-analyst");
    const vcDiligence = nexusBotRegistry.get("nb-vc-due-diligence");
    const fraudInvestigator = nexusBotRegistry.get("nb-fraud-investigation");

    if (!earningsAnalyst || !vcDiligence || !fraudInvestigator) {
      return {
        status: "FAILED",
        summary: "Missing team member agents in registry",
        content: "Required finance specialists are not registered in the agent registry.",
      };
    }

    // Phase 1: Parallel financial analysis
    const [earningsRes, diligenceRes] = await Promise.all([
      runTeamMember(earningsAnalyst, {
        ...input,
        task: `Extract quarterly guidance and performance metrics for: ${input.task}`,
      }),
      runTeamMember(vcDiligence, {
        ...input,
        task: `Audit valuation, TAM/SAM, and unit economics for: ${input.task}`,
      }),
    ]);

    const unfinishedAnalysis = firstUnfinishedStep([earningsRes, diligenceRes]);
    if (unfinishedAnalysis) return unfinishedAnalysis;

    // Phase 2: Fraud & forensic check with upstream context
    const forensicRes = await runTeamMember(fraudInvestigator, {
      ...input,
      task: `Earnings Review:\n${earningsRes.content}\n\nDiligence Memo:\n${diligenceRes.content}\n\nPerform forensic risk and anomaly evaluation for: ${input.task}`,
    });

    if (forensicRes.status !== "COMPLETED") return forensicRes;

    const combinedReport = `# Institutional Financial Evaluation\n\n## 1. Earnings & KPI Analysis\n${earningsRes.content}\n\n## 2. Due Diligence & Valuation\n${diligenceRes.content}\n\n## 3. Forensic Accounting & Risk Audit\n${forensicRes.content}`;

    return {
      status: "COMPLETED",
      summary: "Finance & Diligence Team completed comprehensive evaluation.",
      content: combinedReport,
      deliverables: [
        {
          name: "Financial_Due_Diligence_Report.md",
          type: "markdown",
          content: combinedReport,
        },
      ],
    };
  },
};

export const aiTravelPlannerTeam: NexusBotTeamContract = {
  id: "nb-ai-travel-planner-team",
  name: "NEXUS Curated Travel & Culinary Squad",
  category: "teams",
  description: "Coordinates itinerary routing, neighborhood navigation, and dietary-specific culinary reservations.",
  memberAgentIds: ["nb-travel-planner", "nb-recipe-meal-planning"],
  workflow: [
    {
      stepId: "itinerary_design",
      agentId: "nb-travel-planner",
      taskTemplate: "Design logistics and activity routes for: {{goal}}",
    },
    {
      stepId: "culinary_matching",
      agentId: "nb-recipe-meal-planning",
      taskTemplate: "Curate dining spots and grocery options adhering to dietary needs for: {{goal}}",
      dependsOn: ["itinerary_design"],
    },
  ],
  execute: async (input: NexusBotExecuteInput): Promise<NexusBotAgentOutput> => {
    const travelPlanner = nexusBotRegistry.get("nb-travel-planner");
    const culinaryPlanner = nexusBotRegistry.get("nb-recipe-meal-planning");

    if (!travelPlanner || !culinaryPlanner) {
      return {
        status: "FAILED",
        summary: "Missing travel specialists in registry",
        content: "Travel planner or culinary specialist not registered.",
      };
    }

    const travelRes = await runTeamMember(travelPlanner, input);
    if (travelRes.status !== "COMPLETED") return travelRes;

    const culinaryRes = await runTeamMember(culinaryPlanner, {
      ...input,
      task: `Given this travel itinerary:\n${travelRes.content}\n\nCurate local dining, market visits, and meal recommendations for: ${input.task}`,
    });

    if (culinaryRes.status !== "COMPLETED") return culinaryRes;

    const tripPlan = `# Curated Travel & Dining Dossier\n\n${travelRes.content}\n\n## Culinary & Dining Guide\n${culinaryRes.content}`;

    return {
      status: "COMPLETED",
      summary: "Travel & Culinary Squad finalized complete trip dossier.",
      content: tripPlan,
      deliverables: [
        {
          name: "Trip_and_Dining_Dossier.md",
          type: "markdown",
          content: tripPlan,
        },
      ],
    };
  },
};
