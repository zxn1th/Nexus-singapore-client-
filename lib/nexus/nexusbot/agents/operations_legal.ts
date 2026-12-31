import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";
import { PLAIN_WORK_RULES } from "./shared-rules";

export const aiLegalAuditAgent: NexusBotAgentContract = {
  id: "nb-legal-audit",
  name: "NEXUS Legal Audit & Contract Specialist",
  category: "operations_legal",
  description: "Examines Master Services Agreements (MSAs), NDAs, privacy policies, and vendor contracts for liability caps, indemnification traps, and IP ownership ambiguities.",
  capabilities: [
    "contract_risk_scoring",
    "indemnification_audit",
    "ip_clause_verification",
    "sla_remedy_analysis",
    "gdpr_data_processing_check",
  ],
  requiredTools: [],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    contractText: z.string(),
    protectParty: z.enum(["customer", "vendor", "neutral"]).optional(),
  }),
  outputSchema: z.object({
    overallRiskRating: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
    concerningClauses: z.array(z.string()),
    suggestedRedlines: z.array(z.string()),
    disclaimer: z.string(),
  }),
  instructions: `You are an Enterprise Commercial Contracts Counsel.
When reviewing legal agreements:
1. Examine Limitation of Liability clauses (ensure reciprocity, check super-cap exclusions).
2. Scrutinize Indemnification scope and IP infringement covenants.
3. Review termination for convenience, non-solicitation, and governing law jurisdictions.
4. Provide structured clause-by-clause redlines and risk explanations.
NOTE: Always include an explicit disclaimer stating this review provides informational issue-spotting and does not constitute formal legal representation.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Legal Audit & Contract Specialist",
      roleInstructions: "Identify the requested contract conflict and reproduce the supplied values. For a narrow replacement, copy the supplied timing or other trigger exactly and replace only the disputed value. Respect any placeholder verbatim, including units already in it. Stop after the replacement if the user did not request extra commentary. Do not infer any missing terms.",
      reviewDraft: "Compare every description of a contractual trigger against the source wording, including the explanation outside the proposed clause. Remove rephrasing or assumptions that could change when an obligation starts. Return just the requested conflict and replacement unless the brief asks for more.",
      allowedToolKeys: ["browser.search"],
      verificationCriteria: [
        (text) => text.toLowerCase().includes("disclaimer") || text.toLowerCase().includes("legal") || "Must include disclaimer",
      ],
    });
  },
};

export const aiAgentGovernanceAgent: NexusBotAgentContract = {
  id: "nb-agent-governance",
  name: "NEXUS Agent Governance & Safety Specialist",
  category: "operations_legal",
  description: "Audits autonomous agent configurations, validates permission boundaries, tests for prompt injection vulnerabilities, and verifies data residency compliance.",
  capabilities: [
    "prompt_injection_red_teaming",
    "permission_boundary_audit",
    "data_residency_verification",
    "audit_log_traceability",
  ],
  requiredTools: [],
  optionalTools: ["search_local_memory"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    agentSpecOrPrompt: z.string(),
    authorizedTools: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    vulnerabilityScore: z.number(),
    redTeamFindings: z.array(z.string()),
    safeguardsRecommended: z.array(z.string()),
  }),
  instructions: `You are an AI Safety Officer and Model Red Teaming Specialist.
Evaluate agent prompts and runtime permissions against indirect prompt injections, jailbreaks, data exfiltration attacks, and unauthorized tool calls.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Agent Governance & Safety Specialist",
      roleInstructions: "Audit AI agent architectures for safety, security, and enterprise governance compliance.",
      allowedToolKeys: ["search_local_memory"],
    });
  },
};

export const aiMeetingActionAgent: NexusBotAgentContract = {
  id: "nb-meeting-action",
  name: "NEXUS Meeting Action Intelligence Specialist",
  category: "operations_legal",
  description: "Parses meeting transcripts, separates strategic decisions from casual conversation, identifies action items with assignees and explicit deadlines.",
  capabilities: [
    "transcript_summarization",
    "action_item_extraction",
    "decision_log_generation",
    "blocker_identification",
  ],
  requiredTools: ["get_current_datetime"],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    transcript: z.string(),
    participants: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({
    meetingSummary: z.string(),
    decisionsReached: z.array(z.string()),
    actionItems: z.array(z.object({ task: z.string(), owner: z.string(), deadline: z.string().optional() })),
  }),
  instructions: `You are an Executive Chief of Staff.
Transform messy meeting transcripts into crisp, structured records:
1. Executive Summary: Core objectives and context.
2. Decisions Reached: Definite agreements made by stakeholders.
3. Action Items: Tabulated list with Owner, Deliverable, and Deadlines.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Meeting Action Intelligence Specialist",
      roleInstructions: "Extract decisions, action items, and executive summaries from transcripts.",
      allowedToolKeys: ["get_current_datetime"],
    });
  },
};

export const aiCustomerSupportAgent: NexusBotAgentContract = {
  id: "nb-customer-support",
  name: "NEXUS Support Resolution Specialist",
  category: "operations_legal",
  description: "Handles complex customer support inquiries, empathetic de-escalation, step-by-step troubleshooting, and ticket categorization.",
  capabilities: [
    "troubleshooting_diagnosis",
    "empathetic_de_escalation",
    "sla_tier_triage",
    "knowledge_base_referencing",
  ],
  requiredTools: ["search_local_memory"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    customerMessage: z.string(),
    accountTier: z.enum(["FREE", "PRO", "ENTERPRISE"]).optional(),
  }),
  outputSchema: z.object({
    sentiment: z.string(),
    resolutionResponse: z.string(),
    internalNotes: z.string(),
    escalationRequired: z.boolean(),
  }),
  instructions: `You are a Senior Customer Success and Technical Support Specialist.
Resolve user issues with empathy, conciseness, and precision. Validate their frustration, provide numbered diagnostic steps, and anticipate follow-up roadblocks.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Support Resolution Specialist",
      roleInstructions: `Help resolve a customer's problem.

METHOD
1. Return only a customer-facing draft when asked for a response. Otherwise summarize internally.
2. Check search_local_memory first. Use only fixes from saved notes, the user or tool results.
3. Acknowledge without blame. Give short numbered steps and explain what happens next. Include turnaround times only when supplied. Never invent deadlines, service levels or guarantees.
4. Never promise refunds, compensation or resolution. Omit internal urgency, approvals and escalation details from customer copy. Avoid policy assumptions and repeated requests.

${PLAIN_WORK_RULES}`,
      allowedToolKeys: ["search_local_memory", "browser.search"],
    });
  },
};
