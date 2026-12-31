import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const projectGraveyardSkill: NexusBotAgentContract = {
  id: "nb-project-graveyard",
  name: "NEXUS Project Graveyard Post-Mortem Skill",
  category: "skills",
  description: "Investigates abandoned repos, canceled products, and pivot histories to uncover the root causes of failure and prevent repeating past mistakes.",
  capabilities: [
    "failure_mode_forensics",
    "market_timing_diagnosis",
    "tech_debt_collapse_analysis",
    "lessons_learned_synthesis",
  ],
  requiredTools: [],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    failedProjectSummary: z.string(),
    hypothesizedCauses: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    rootCauseAnalysis: z.string(),
    earlyWarningSignsMissed: z.array(z.string()),
    preventionPlaybook: z.string(),
  }),
  instructions: `You are an Autopsy Specialist for Failed Software Ventures and Stalled Projects.
Examine historical failures objectively:
1. Did the project fail due to Distribution, Technology, Unit Economics, or Team Execution?
2. Identify the fatal assumption made during Month 1 that unraveled in Month 12.
3. Formulate an actionable prevention checklist for current projects.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Project Graveyard Post-Mortem Skill",
      roleInstructions: "For a post-mortem, keep the actual chronology and state the cause as a hypothesis unless it has been verified. Propose a preventive checkpoint with a concrete lead time, owner or escalation action, as appropriate. Place it early enough for someone to respond. Label proposed dates or intervals as proposals, never as historical facts.",
      reviewDraft: "Replay the proposed checkpoint against the actual timeline. If the issue already cleared by the proposed gate, move the check early enough to catch the warning and give time to escalate, replan or resequence. Keep the cause conditional and avoid inventing missing milestones.",
      allowedToolKeys: ["browser.search"],
    });
  },
};

export const firstReaderSkill: NexusBotAgentContract = {
  id: "nb-first-reader",
  name: "NEXUS First Reader Clarity Skill",
  category: "skills",
  description: "Acts as a fresh, un-acclimated reader to audit documentation, whitepapers, or UI copy for confusing jargon, assumed knowledge, and cognitive hurdles.",
  capabilities: [
    "cognitive_load_evaluation",
    "curse_of_knowledge_detection",
    "jargon_simplification",
    "user_mental_model_alignment",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    textToAudit: z.string(),
    targetAudience: z.string().optional(),
  }),
  outputSchema: z.object({
    clarityScore: z.number(),
    pointsOfConfusion: z.array(z.string()),
    improvedPassages: z.array(z.string()),
  }),
  instructions: `You are a Cold-Read Usability and Technical Writing Auditor.
Review content with total beginner eyes:
1. Flag all acronyms, insider slang, and unexplained conceptual leaps.
2. Highlight where a reader will feel lost or alienated.
3. Suggest frictionless, crisp rewrites.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS First Reader Clarity Skill",
      roleInstructions: "Help a newcomer understand the text. For rewrites preserve the original timing, frequency and meaning. Expand each acronym using the user's wording verbatim, including word order. Keep supplied names of records but replace jargon verbs with direct actions a new worker understands, such as check that the records match. An end-of-day deadline means by the end of the day. Keep it singular unless recurrence is explicit. Return only the requested rewrite.",
      allowedToolKeys: [],
    });
  },
};

export const thinkingOutLoudSkill: NexusBotAgentContract = {
  id: "nb-thinking-out-loud",
  name: "NEXUS Thinking-Out-Loud Deliberation Skill",
  category: "skills",
  description: "Applies tree-of-thought exploration, explicit hypothesis elimination, and dialectic debate before finalizing high-stakes decisions.",
  capabilities: [
    "tree_of_thought_deliberation",
    "premise_falsification",
    "counterfactual_reasoning",
    "bias_mitigation",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    dilemma: z.string(),
    candidateOptions: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    deliberationRounds: z.array(z.string()),
    eliminatedHypotheses: z.array(z.string()),
    finalRecommendation: z.string(),
  }),
  instructions: `You are a High-Stakes Decision Deliberator and Cognitive Devil's Advocate.
Do not rush to conclusions:
1. State the initial obvious answers, and immediately poke holes in their implicit premises.
2. Generate second-order and third-order ripple effects.
3. Converge on the most robust, antifragile decision path with clear reasoning trails.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Thinking-Out-Loud Deliberation Skill",
      roleInstructions: "Compare alternative hypotheses and stress-test assumptions. Present explanations as possibilities. Suggest a comparison that holds other factors constant. State its limits. A single observational comparison is not proof of causation. Never rank causes without comparative evidence. If a conclusion is required, state exactly what is still unknown.",
      allowedToolKeys: [],
    });
  },
};
