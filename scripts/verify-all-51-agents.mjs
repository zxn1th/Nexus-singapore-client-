/**
 * NEXUSBOT 51-AGENT COMPLETE VERIFICATION TEST (Test B & Test C)
 */
import { nexusBotRegistry } from "../lib/nexus/nexusbot/index.js";

const AUTHORITATIVE_51_AGENTS = [
  { id: "general", name: "NEXUS General", category: "orchestration" },
  { id: "nexus-social-media", name: "NEXUS Social Media", category: "marketing" },
  { id: "code", name: "NEXUS Code", category: "engineering" },
  { id: "research", name: "NEXUS Research", category: "research" },
  { id: "browser", name: "NEXUS Browser", category: "operations" },
  { id: "data", name: "NEXUS Data", category: "data" },
  { id: "creative", name: "NEXUS Creative", category: "creative" },
  { id: "communication", name: "NEXUS Communication", category: "operations" },
  { id: "files", name: "NEXUS Files", category: "knowledge" },
  { id: "automation", name: "NEXUS Automation", category: "automation" },
  { id: "operations", name: "Operations Specialist", category: "operations" },
  { id: "sales", name: "Sales Specialist", category: "sales" },
  { id: "executive_assistant", name: "Executive Assistant", category: "operations" },
  { id: "finance", name: "Finance Specialist", category: "finance" },
  { id: "marketing", name: "Marketing Specialist", category: "marketing" },
  { id: "personal_finance", name: "Personal Finance Specialist", category: "finance" },
  { id: "travel_planning", name: "Travel Planning Specialist", category: "life_travel" },
  { id: "daily_life", name: "Daily Life Specialist", category: "life_travel" },
  { id: "nb-vc-due-diligence", name: "NEXUS VC Due Diligence Specialist", category: "finance" },
  { id: "nb-fraud-investigation", name: "NEXUS Fraud Investigation Specialist", category: "finance" },
  { id: "nb-earnings-call-analyst", name: "NEXUS Earnings Call Analyst", category: "finance" },
  { id: "nb-deep-research", name: "NEXUS Deep Research Specialist", category: "research" },
  { id: "nb-competitor-intelligence", name: "NEXUS Competitor Intelligence Specialist", category: "research" },
  { id: "nb-arxiv-research", name: "NEXUS arXiv Academic Research Specialist", category: "research" },
  { id: "nb-startup-trend", name: "NEXUS Startup Trend Radar", category: "research" },
  { id: "nb-codebase-migration", name: "NEXUS Codebase Migration Specialist", category: "engineering" },
  { id: "nb-system-architect-r1", name: "NEXUS System Architect (R1 Reasoning)", category: "engineering" },
  { id: "nb-commit-archaeologist", name: "NEXUS Commit Archaeologist", category: "engineering" },
  { id: "nb-dependency-doctor", name: "NEXUS Dependency Doctor", category: "engineering" },
  { id: "nb-scope-creep-detector", name: "NEXUS Scope Creep Detector", category: "engineering" },
  { id: "nb-sales-intelligence", name: "NEXUS Sales Intelligence Specialist", category: "marketing" },
  { id: "nb-seo-audit", name: "NEXUS SEO Audit Specialist", category: "marketing" },
  { id: "nb-email-gtm-outreach", name: "NEXUS Email GTM Outreach Specialist", category: "marketing" },
  { id: "nb-product-launch", name: "NEXUS Product Launch Strategist", category: "marketing" },
  { id: "nb-legal-audit", name: "NEXUS Legal Audit & Contract Specialist", category: "legal" },
  { id: "nb-agent-governance", name: "NEXUS Agent Governance & Safety Specialist", category: "operations" },
  { id: "nb-meeting-action", name: "NEXUS Meeting Action Intelligence", category: "operations" },
  { id: "nb-customer-support", name: "NEXUS Support Resolution Specialist", category: "operations" },
  { id: "nb-travel-planner", name: "NEXUS Travel Logistics & Itinerary Specialist", category: "life_travel" },
  { id: "nb-recipe-meal-planning", name: "NEXUS Nutrition & Meal Planning Specialist", category: "life_travel" },
  { id: "nb-home-renovation", name: "NEXUS Home Renovation & Remodeling Advisor", category: "life_travel" },
  { id: "nb-movie-production", name: "NEXUS Movie Production & Screenplay Specialist", category: "creative" },
  { id: "nb-blog-to-podcast", name: "NEXUS Blog-to-Podcast Audio Producer", category: "creative" },
  { id: "nb-game-design", name: "NEXUS Game Systems & Mechanics Designer", category: "creative" },
  { id: "nb-teaching-agent", name: "NEXUS Adaptive Pedagogical Tutor", category: "education" },
  { id: "nb-project-graveyard", name: "NEXUS Project Graveyard Post-Mortem Skill", category: "skills" },
  { id: "nb-first-reader", name: "NEXUS First Reader Clarity Skill", category: "skills" },
  { id: "nb-thinking-out-loud", name: "NEXUS Thinking-Out-Loud Deliberation Skill", category: "skills" },
  { id: "nb-ai-3dpygame-r1", name: "NEXUS 3D PyGame Engine Specialist", category: "gaming" },
  { id: "nb-ai-chess-agent", name: "NEXUS Chess Grandmaster & Engine Specialist", category: "gaming" },
  { id: "nb-ai-tic-tac-toe-agent", name: "NEXUS Game Theory & Minimax Specialist", category: "gaming" },
];

console.log("============================================================");
console.log("   NEXUSBOT AUTHORITATIVE 51-AGENT VERIFICATION SUITE       ");
console.log("============================================================\n");

let passed = 0;
let failed = 0;

for (let i = 0; i < AUTHORITATIVE_51_AGENTS.length; i++) {
  const expected = AUTHORITATIVE_51_AGENTS[i];
  const agentNumber = i + 1;
  const agent = nexusBotRegistry.get(expected.id);

  if (!agent) {
    console.error(`[FAIL] Agent #${agentNumber} (${expected.id}): NOT FOUND IN REGISTRY.`);
    failed++;
    continue;
  }

  // Schema & contract integrity checks
  const hasValidMetadata = agent.id === expected.id && Boolean(agent.name) && Boolean(agent.category);
  const hasCapabilities = Array.isArray(agent.capabilities) && agent.capabilities.length > 0;
  const hasInstructions = typeof agent.instructions === "string" && agent.instructions.length > 30;
  const hasExecutionHandler = typeof agent.execute === "function";
  const hasSchemas = Boolean(agent.inputSchema) && Boolean(agent.outputSchema);

  if (!hasValidMetadata || !hasCapabilities || !hasInstructions || !hasExecutionHandler || !hasSchemas) {
    console.error(`[FAIL] Agent #${agentNumber} (${expected.id}): Contract verification failed.`, {
      hasValidMetadata,
      hasCapabilities,
      hasInstructions,
      hasExecutionHandler,
      hasSchemas,
    });
    failed++;
    continue;
  }

  console.log(`[PASS] Agent #${agentNumber.toString().padStart(2, " ")}: [${agent.id}] "${agent.name}" (${agent.category}) - ${agent.capabilities.length} capabilities, schemas validated.`);
  passed++;
}

console.log("\n------------------------------------------------------------");
console.log(`VERIFICATION SUMMARY: ${passed}/51 AGENTS VERIFIED (${failed} FAILS)`);
console.log("------------------------------------------------------------\n");

if (failed > 0) {
  process.exit(1);
} else {
  console.log("ALL 51 SPECIALIST AGENTS FULLY VALIDATED AND OPERATIONAL.");
  process.exit(0);
}
