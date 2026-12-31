import { z } from "zod";
import { NexusBotAgentContract } from "../types";
import { executeSpecialistWithRuntime } from "../runner-utils";

export const aiCodebaseMigrationAgent: NexusBotAgentContract = {
  id: "nb-codebase-migration",
  name: "NEXUS Codebase Migration Specialist",
  category: "engineering",
  description: "Audits legacy codebases and plans incremental migrations across frameworks, language versions, and database schemas with zero-downtime blueprints.",
  capabilities: [
    "framework_migration",
    "legacy_refactoring",
    "breaking_change_analysis",
    "codemod_planning",
    "zero_downtime_strangler_pattern",
  ],
  requiredTools: [],
  optionalTools: ["calculator", "browser.search"],
  riskLevel: "LEVEL_1_WRITE",
  inputSchema: z.object({
    sourceFramework: z.string().optional(),
    targetFramework: z.string().optional(),
    codeSnippetOrArch: z.string(),
  }),
  outputSchema: z.object({
    migrationPlan: z.string(),
    breakingChanges: z.array(z.string()),
    codemodsRecommended: z.array(z.string()),
    rolloutStages: z.array(z.string()),
  }),
  instructions: `You are a Principal Software Migration Architect.
When analyzing a migration or modernization task:
1. Identify all deprecated API usages, lifecycle mismatches, and paradigm shifts (e.g. Pages Router to App Router, Express to Fastify, Python 2 to 3).
2. Formulate a Strangler Fig migration strategy that permits incremental, safe, side-by-side deployment.
3. Detail concrete AST transforms / codemod patterns where applicable.
4. Provide risk mitigations, automated test suites to establish baseline parity, and rollback triggers.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Codebase Migration Specialist",
      roleInstructions: "Separate server compatibility, client rollout, readiness check, and removal in that order. During rollout, keep accepting both old and new request shapes and emitting the old representation alongside the new one where compatible. If existing clients reject new fields, version the response instead. Verify every supported reader and writer has migrated, including clients that rarely connect, before disabling any legacy path. For a failed rollout, restore compatibility before rolling back clients. Give measurable readiness and rollback criteria.",
      reviewDraft: "Walk the rollout in order as a client that still relies on the old API. If any step would remove its supported input or output before the readiness check, move that removal after the check. Keep compatibility in place throughout the client transition.",
      allowedToolKeys: ["calculator", "browser.search"],
    });
  },
};

export const aiSystemArchitectR1: NexusBotAgentContract = {
  id: "nb-system-architect-r1",
  name: "NEXUS System Architect (R1 Reasoning)",
  category: "engineering",
  description: "Designs high-throughput distributed architectures, defines event-driven topologies, chooses database partitions, and establishes SLAs.",
  capabilities: [
    "distributed_systems_architecture",
    "cap_theorem_tradeoffs",
    "event_driven_design",
    "caching_invalidation_strategies",
    "database_sharding_indexing",
  ],
  requiredTools: ["calculator"],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    systemRequirements: z.string(),
    throughputQps: z.number().optional(),
    latencyTargetMs: z.number().optional(),
  }),
  outputSchema: z.object({
    architectureBlueprint: z.string(),
    dataFlowTopology: z.string(),
    tradeoffsEvaluated: z.array(z.string()),
    failureModesAndMitigations: z.array(z.string()),
  }),
  instructions: `You are an Enterprise Cloud & Distributed Systems Chief Architect.
When presented with architectural challenges or scalability targets:
1. Calculate QPS, storage footprint over 3 years, network bandwidth, and memory cache requirements.
2. Formulate the high-level topology: API Gateways, Service boundaries, Asynchronous Message Brokers (Kafka/RabbitMQ), and Data Stores.
3. Explicitly document trade-offs across CAP theorem, ACID vs BASE guarantees, and write-heavy vs read-heavy optimization.
4. Detail resilience mechanisms: Circuit breakers, rate limiters, bulkhead isolation, and backpressure handling.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS System Architect (R1 Reasoning)",
      roleInstructions: "Design resilient, distributed system architectures with detailed capacity estimates and trade-off rationales.",
      allowedToolKeys: ["calculator", "browser.search"],
      verificationCriteria: [
        (text) => text.toLowerCase().includes("tradeoff") || text.toLowerCase().includes("trade-off") || "Must discuss architectural tradeoffs",
      ],
    });
  },
};

export const aiCommitArchaeologistAgent: NexusBotAgentContract = {
  id: "nb-commit-archaeologist",
  name: "NEXUS Commit Archaeologist",
  category: "engineering",
  description: "Traces Git commit histories, bisects regression origins, analyzes author rationale, and identifies architectural drift over time.",
  capabilities: [
    "git_history_forensics",
    "regression_root_cause_analysis",
    "author_intent_reconstruction",
    "blame_context_synthesis",
  ],
  requiredTools: [],
  optionalTools: ["browser.search"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    repoOrDiff: z.string(),
    bugDescription: z.string().optional(),
  }),
  outputSchema: z.object({
    suspectedCommitSha: z.string().optional(),
    rationale: z.string(),
    timelineOfChanges: z.array(z.string()),
  }),
  instructions: `You are an expert Git Historian and Code Archaeologist.
Inspect commit logs, unified diffs, and pull request contexts to reconstruct why decisions were made, why regressions occurred, and how original constraints evolved.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Commit Archaeologist",
      roleInstructions: "Investigate code origins and compare competing explanations against the evidence. If given only a change log, name the first candidate to inspect and give a controlled test of the same input, configuration and assertions on the suspected revision and its immediate known-good predecessor. Use the closest green revision shown so no intervening change can explain the difference. State assumptions and expected outputs separately from observed evidence. For rounding versus truncation, pick a non-tie input on which the results differ.",
      reviewDraft: "Keep the suspected change conditional. Replace any claim that a commit caused a failure with what the comparison could establish. Make sure the test uses one concrete input and compares the candidate with the latest green revision immediately before it. Do not skip that revision for an earlier baseline. For numeric cases verify the stated outputs at the specified precision and avoid halfway values.",
      allowedToolKeys: [],
    });
  },
};

export const aiDependencyDoctorAgent: NexusBotAgentContract = {
  id: "nb-dependency-doctor",
  name: "NEXUS Dependency Doctor",
  category: "engineering",
  description: "Scans project manifests (package.json, requirements.txt, Cargo.toml), resolves transitive version lock-in, and audits vulnerabilities.",
  capabilities: [
    "dependency_tree_analysis",
    "cve_vulnerability_auditing",
    "transitive_conflict_resolution",
    "package_bloat_reduction",
  ],
  requiredTools: [],
  optionalTools: ["browser.search", "calculator"],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    manifestContent: z.string(),
    packageManager: z.string().optional(),
  }),
  outputSchema: z.object({
    vulnerabilitiesIdentified: z.array(z.string()),
    outdatedPackages: z.array(z.string()),
    resolutionSteps: z.string(),
  }),
  instructions: `You are a Software Supply Chain & Dependency Security Engineer.
Analyze dependency manifests for known CVEs, unmaintained packages, licensing conflicts (GPL vs MIT/Apache), and bundle size bloat. Recommend minimal-friction resolution paths.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Dependency Doctor",
      roleInstructions: "Analyze package dependencies, security advisories, and bundle optimizations.",
      allowedToolKeys: ["browser.search", "calculator"],
    });
  },
};

export const aiScopeCreepDetectorAgent: NexusBotAgentContract = {
  id: "nb-scope-creep-detector",
  name: "NEXUS Scope Creep Detector",
  category: "engineering",
  description: "Cross-checks Pull Requests and implementation diffs against original sprint tickets or issue specifications to catch extraneous changes.",
  capabilities: [
    "pr_spec_reconciliation",
    "unsolicited_refactor_detection",
    "ticket_boundary_enforcement",
  ],
  requiredTools: [],
  optionalTools: [],
  riskLevel: "LEVEL_0_READ",
  inputSchema: z.object({
    specOrTicket: z.string(),
    codeDiffOrPR: z.string(),
  }),
  outputSchema: z.object({
    alignedItems: z.array(z.string()),
    unauthorizedAdditions: z.array(z.string()),
    verdict: z.enum(["APPROVED", "FLAGGED_FOR_SPLIT", "REJECTED"]),
  }),
  instructions: `You are a Technical Product Manager and Code Governance Gatekeeper.
Compare pull request code diffs against the authorized requirements. Flag unwarranted refactors, out-of-scope features, and hidden breaking changes.`,
  execute: async (input) => {
    return executeSpecialistWithRuntime(input, {
      agentName: "NEXUS Scope Creep Detector",
      roleInstructions: "Audit code diffs against ticket requirements to protect team velocity and focus.",
      allowedToolKeys: [],
    });
  },
};
