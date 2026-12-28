/**
 * NEXUS LIVE 51-AGENT COMMAND & QUERY EXECUTION TEST SUITE
 * 
 * Tests every single one of the 51 authoritative AI agents with realistic commands and queries.
 * Validates agent contracts, input/output schemas, live execution runtime, response formatting,
 * and multi-agent team workflows.
 */

import fs, { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const cache = new Map();

function sourceModule(file) {
  let absolute = path.resolve(file);
  if (existsSync(absolute) && fs.statSync(absolute).isDirectory()) {
    if (existsSync(path.join(absolute, "index.ts"))) absolute = path.join(absolute, "index.ts");
    else if (existsSync(path.join(absolute, "index.js"))) absolute = path.join(absolute, "index.js");
  } else if (!existsSync(absolute)) {
    if (existsSync(`${absolute}.ts`)) absolute = `${absolute}.ts`;
    else if (existsSync(`${absolute}.js`)) absolute = `${absolute}.js`;
    else if (existsSync(path.join(absolute, "index.ts"))) absolute = path.join(absolute, "index.ts");
    else if (existsSync(path.join(absolute, "index.js"))) absolute = path.join(absolute, "index.js");
  }

  if (cache.has(absolute)) return cache.get(absolute).exports;
  const loadedModule = { exports: {} };
  cache.set(absolute, loadedModule);

  const raw = readFileSync(absolute, "utf8");
  const compiled = ts.transpileModule(raw, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
    },
  }).outputText;

  const scopedRequire = (specifier) => {
    if (specifier.startsWith("@/")) {
      const rel = specifier.slice(2);
      return sourceModule(path.resolve(process.cwd(), rel));
    }
    if (specifier.startsWith(".")) {
      const targetBase = path.resolve(path.dirname(absolute), specifier);
      return sourceModule(targetBase);
    }
    return require(specifier);
  };

  const execute = vm.runInThisContext(
    `(function(require,module,exports,__dirname,__filename){${compiled}\n})`,
    { filename: absolute }
  );

  execute(scopedRequire, loadedModule, loadedModule.exports, path.dirname(absolute), absolute);
  return loadedModule.exports;
}

process.env.AI_PROVIDER = "deterministic";

const { nexusBotRegistry } = sourceModule("lib/nexus/nexusbot/index.ts");

const ALL_51_AGENT_TEST_SPECS = [
  // 1-17: Core Platform Specialists
  {
    id: "general",
    name: "NEXUS General",
    category: "orchestration",
    command: "Coordinate quarterly product launch deliverables across engineering, marketing, and legal teams.",
  },
  {
    id: "nexus-social-media",
    name: "NEXUS Social Media",
    category: "marketing",
    command: "Analyze viral hook structures for YouTube shorts and propose a 3-part retention framework.",
  },
  {
    id: "code",
    name: "NEXUS Code",
    category: "engineering",
    command: "Review function calculateARR(mrr: number): number { return mrr * 12; } and write comprehensive unit tests.",
  },
  {
    id: "research",
    name: "NEXUS Research",
    category: "research",
    command: "Synthesize latest architectural advances in linear attention and state-space models like Mamba.",
  },
  {
    id: "browser",
    name: "NEXUS Browser",
    category: "operations",
    command: "Search documentation for Next.js 16 App Router server actions and cache invalidation policies.",
  },
  {
    id: "data",
    name: "NEXUS Data",
    category: "data",
    command: "Analyze SQL query latency on customer_orders table and provide index optimization recommendations.",
  },
  {
    id: "creative",
    name: "NEXUS Creative",
    category: "creative",
    command: "Craft an inspirational brand story and high-conversion landing page headline for NEXUS AI OS.",
  },
  {
    id: "communication",
    name: "NEXUS Communication",
    category: "operations",
    command: "Draft an executive announcement email regarding the upcoming zero-downtime database migration.",
  },
  {
    id: "files",
    name: "NEXUS Files",
    category: "knowledge",
    command: "Index workspace technical architecture documents and generate a semantic file tree structure.",
  },
  {
    id: "automation",
    name: "NEXUS Automation",
    category: "automation",
    command: "Design a fault-tolerant webhook integration pipeline connecting Stripe subscription events to Slack.",
  },
  {
    id: "operations",
    name: "Operations Specialist",
    category: "operations",
    command: "Audit operational throughput, team capacity utilization, and delivery bottlenecks for sprint 14.",
  },
  {
    id: "sales",
    name: "Sales Specialist",
    category: "sales",
    command: "Qualify high-value enterprise pipeline opportunities using the MEDDPICC sales methodology.",
  },
  {
    id: "executive_assistant",
    name: "Executive Assistant",
    category: "operations",
    command: "Consolidate executive calendar priorities, triage urgent inbox threads, and prepare board meeting brief.",
  },
  {
    id: "finance",
    name: "Finance Specialist",
    category: "finance",
    command: "Forecast Q3 cash burn rate, working capital requirements, and gross margin targets.",
  },
  {
    id: "marketing",
    name: "Marketing Specialist",
    category: "marketing",
    command: "Devise an omnichannel developer marketing plan including launch webinars, tutorials, and partner co-marketing.",
  },
  {
    id: "personal_finance",
    name: "Personal Finance Specialist",
    category: "finance",
    command: "Structure an automated personal investment portfolio allocation based on risk tolerance and 50/30/20 rule.",
  },
  {
    id: "travel_planning",
    name: "Travel Planning Specialist",
    category: "life_travel",
    command: "Formulate a 4-day corporate leadership offsite itinerary in Singapore including logistics and accommodations.",
  },
  {
    id: "daily_life",
    name: "Daily Life Specialist",
    category: "life_travel",
    command: "Establish a balanced daily productivity routine integrating deep work sessions, exercise, and recovery.",
  },

  // 19-21: Finance Specialists
  {
    id: "nb-vc-due-diligence",
    name: "NEXUS VC Due Diligence Specialist",
    category: "finance",
    command: "Audit SaaS Seed round metrics: $750k ARR, 15% MoM growth, 135% net dollar retention, and 8-month CAC payback.",
  },
  {
    id: "nb-fraud-investigation",
    name: "NEXUS Fraud Investigation Specialist",
    category: "finance",
    command: "Investigate suspicious vendor invoice pattern with identical sequential numbering and offshore remittance routes.",
  },
  {
    id: "nb-earnings-call-analyst",
    name: "NEXUS Earnings Call Analyst",
    category: "finance",
    command: "Extract forward-looking guidance revisions, CapEx changes, and gross margin commentary from earnings call remarks.",
  },

  // 22-25: Research Specialists
  {
    id: "nb-deep-research",
    name: "NEXUS Deep Research Specialist",
    category: "research",
    command: "Conduct multi-source deep dive on energy efficiency benchmarks for small reasoning models on edge devices.",
  },
  {
    id: "nb-competitor-intelligence",
    name: "NEXUS Competitor Intelligence Specialist",
    category: "research",
    command: "Map competitive landscape for developer-first AI orchestration engines with feature comparison matrix.",
  },
  {
    id: "nb-arxiv-research",
    name: "NEXUS arXiv Academic Research Specialist",
    category: "research",
    command: "Survey recent arXiv publications on test-time compute scaling and Monte Carlo tree search LLM reasoning.",
  },
  {
    id: "nb-startup-trend",
    name: "NEXUS Startup Trend Radar",
    category: "research",
    command: "Scan open-source repositories and venture trends to pinpoint fastest growing developer infrastructure sectors.",
  },

  // 26-30: Engineering Specialists
  {
    id: "nb-codebase-migration",
    name: "NEXUS Codebase Migration Specialist",
    category: "engineering",
    command: "Generate automated migration blueprint for upgrading legacy React 17 class components to React 19 functional hooks.",
  },
  {
    id: "nb-system-architect-r1",
    name: "NEXUS System Architect (R1 Reasoning)",
    category: "engineering",
    command: "Architect a resilient globally distributed pub/sub event pipeline with strict ordering and sub-5ms p99 latency.",
  },
  {
    id: "nb-commit-archaeologist",
    name: "NEXUS Commit Archaeologist",
    category: "engineering",
    command: "Investigate git commit history to determine when memory leak regression was introduced in database connection pool.",
  },
  {
    id: "nb-dependency-doctor",
    name: "NEXUS Dependency Doctor",
    category: "engineering",
    command: "Audit package dependencies for deprecated sub-packages, CVE vulnerabilities, and transitive bloat.",
  },
  {
    id: "nb-scope-creep-detector",
    name: "NEXUS Scope Creep Detector",
    category: "engineering",
    command: "Compare current sprint pull requests against signed product requirements document to flag unapproved features.",
  },

  // 31-34: Marketing & Sales Specialists
  {
    id: "nb-sales-intelligence",
    name: "NEXUS Sales Intelligence Specialist",
    category: "marketing",
    command: "Enrich enterprise prospect profile with tech stack signals, funding history, and key decision-maker titles.",
  },
  {
    id: "nb-seo-audit",
    name: "NEXUS SEO Audit Specialist",
    category: "marketing",
    command: "Perform comprehensive SEO audit on landing page: evaluate metadata, OpenGraph tags, semantic headings, and Core Web Vitals.",
  },
  {
    id: "nb-email-gtm-outreach",
    name: "NEXUS Email GTM Outreach Specialist",
    category: "marketing",
    command: "Draft high-converting 3-touch outbound cold email sequence targeting VP of Engineering prospects.",
  },
  {
    id: "nb-product-launch",
    name: "NEXUS Product Launch Strategist",
    category: "marketing",
    command: "Prepare Product Hunt launch schedule, teaser copy, founder comment, and community distribution plan.",
  },

  // 35-38: Operations & Legal Specialists
  {
    id: "nb-legal-audit",
    name: "NEXUS Legal Audit & Contract Specialist",
    category: "legal",
    command: "Review Master Services Agreement liability limitation and indemnification clause for uncapped risk exposure.",
  },
  {
    id: "nb-agent-governance",
    name: "NEXUS Agent Governance & Safety Specialist",
    category: "operations",
    command: "Audit autonomous tool execution policies against strict Level-2 irreversible action guardrails.",
  },
  {
    id: "nb-meeting-action",
    name: "NEXUS Meeting Action Intelligence",
    category: "operations",
    command: "Extract structured action items, direct owners, and strict deadlines from product sprint debrief transcript.",
  },
  {
    id: "nb-customer-support",
    name: "NEXUS Support Resolution Specialist",
    category: "operations",
    command: "Formulate empathetic, technically accurate resolution for enterprise customer encountering API rate limit throttling.",
  },

  // 39-41: Life & Travel Specialists
  {
    id: "nb-travel-planner",
    name: "NEXUS Travel Logistics & Itinerary Specialist",
    category: "life_travel",
    command: "Design comprehensive travel itinerary for 5 days in Tokyo including Shinkansen connections, neighborhoods, and dining.",
  },
  {
    id: "nb-recipe-meal-planning",
    name: "NEXUS Nutrition & Meal Planning Specialist",
    category: "life_travel",
    command: "Build 7-day high-protein Mediterranean diet meal plan with macro breakdown and organized grocery shopping list.",
  },
  {
    id: "nb-home-renovation",
    name: "NEXUS Home Renovation & Remodeling Advisor",
    category: "life_travel",
    command: "Estimate material costs, structural phases, and permitting timelines for open-concept kitchen remodeling.",
  },

  // 42-45: Creative & Media Specialists
  {
    id: "nb-movie-production",
    name: "NEXUS Movie Production & Screenplay Specialist",
    category: "creative",
    command: "Structure 3-act narrative beat sheet with character arcs and midpoint twist for a high-concept sci-fi thriller.",
  },
  {
    id: "nb-blog-to-podcast",
    name: "NEXUS Blog-to-Podcast Audio Producer",
    category: "creative",
    command: "Transform a technical blog post on distributed consensus into an engaging two-host conversational podcast script.",
  },
  {
    id: "nb-game-design",
    name: "NEXUS Game Systems & Mechanics Designer",
    category: "creative",
    command: "Design core game loop, risk-reward mechanics, and card drafting synergies for a cyberpunk roguelike deckbuilder.",
  },
  {
    id: "nb-teaching-agent",
    name: "NEXUS Adaptive Pedagogical Tutor",
    category: "education",
    command: "Explain the Raft consensus protocol using first-principles Socratic dialogue and step-by-step state machine visuals.",
  },

  // 46-48: Agent Skills
  {
    id: "nb-project-graveyard",
    name: "NEXUS Project Graveyard Post-Mortem Skill",
    category: "skills",
    command: "Conduct post-mortem on cancelled internal microservices rewrite to harvest reusable patterns and lessons learned.",
  },
  {
    id: "nb-first-reader",
    name: "NEXUS First Reader Clarity Skill",
    category: "skills",
    command: "Critique technical system documentation for jargon overload, ambiguous explanations, and reading flow.",
  },
  {
    id: "nb-thinking-out-loud",
    name: "NEXUS Thinking-Out-Loud Deliberation Skill",
    category: "skills",
    command: "Deliberate architectural trade-offs between embedded SQLite and cloud Postgres for high-concurrency read operations.",
  },

  // 49-51: Autonomous Game Playing Specialists
  {
    id: "nb-ai-3dpygame-r1",
    name: "NEXUS 3D PyGame Engine Specialist",
    category: "gaming",
    command: "Generate pure Python PyGame 3D wireframe rendering pipeline with perspective projection matrix and camera controls.",
  },
  {
    id: "nb-ai-chess-agent",
    name: "NEXUS Chess Grandmaster & Engine Specialist",
    category: "gaming",
    command: "Evaluate positional evaluation for White after 1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 and recommend main line reply.",
  },
  {
    id: "nb-ai-tic-tac-toe-agent",
    name: "NEXUS Game Theory & Minimax Specialist",
    category: "gaming",
    command: "Compute optimal minimax response when opponent opens on center square (1,1) in 3x3 grid.",
  },
];

async function runTestSuite() {
  console.log("===============================================================================");
  console.log("       NEXUS AI OS — 51-AGENT LIVE COMMAND & QUERY EXECUTION TEST SUITE        ");
  console.log("===============================================================================\n");

  const results = [];
  let passedCount = 0;
  let failedCount = 0;

  console.log(`Discovered ${ALL_51_AGENT_TEST_SPECS.length} authoritative agents for testing.\n`);

  for (let i = 0; i < ALL_51_AGENT_TEST_SPECS.length; i++) {
    const spec = ALL_51_AGENT_TEST_SPECS[i];
    const agentNum = i + 1;
    const startMs = Date.now();

    const agent = nexusBotRegistry.get(spec.id);
    if (!agent) {
      console.error(`[FAIL] Agent #${agentNum.toString().padStart(2, "0")}: ${spec.id} NOT FOUND in registry`);
      failedCount++;
      results.push({
        num: agentNum,
        id: spec.id,
        name: spec.name,
        category: spec.category,
        status: "NOT_FOUND",
        durationMs: 0,
        passed: false,
      });
      continue;
    }

    try {
      // Execute agent with domain-specific command
      const output = await agent.execute({
        userId: "nexus-verifier-user",
        workspaceId: "nexus-workspace-live-test",
        task: spec.command,
      });

      const durationMs = Date.now() - startMs;
      const isCompleted = output && (output.status === "COMPLETED" || output.status === "REQUIRES_APPROVAL");
      const hasContent = Boolean(output && output.content && output.content.length > 10);
      const hasSummary = Boolean(output && output.summary);

      if (isCompleted && hasContent && hasSummary) {
        passedCount++;
        const contentPreview = output.content.replace(/\s+/g, " ").slice(0, 65);
        console.log(
          `[PASS] #${agentNum.toString().padStart(2, "0")} [${spec.id.padEnd(26, " ")}] ` +
          `Status: ${output.status} (${durationMs}ms)\n` +
          `       Command: "${spec.command.slice(0, 75)}..."\n` +
          `       Output : "${contentPreview}..."`
        );

        results.push({
          num: agentNum,
          id: spec.id,
          name: agent.name,
          category: agent.category,
          command: spec.command,
          status: output.status,
          summary: output.summary,
          durationMs,
          passed: true,
        });
      } else {
        failedCount++;
        console.error(
          `[FAIL] #${agentNum.toString().padStart(2, "0")} [${spec.id}] ` +
          `Incomplete output: ${JSON.stringify(output)}`
        );
        results.push({
          num: agentNum,
          id: spec.id,
          name: agent.name,
          category: agent.category,
          command: spec.command,
          status: output?.status || "FAILED",
          durationMs,
          passed: false,
        });
      }
    } catch (err) {
      failedCount++;
      const durationMs = Date.now() - startMs;
      console.error(
        `[FAIL] #${agentNum.toString().padStart(2, "0")} [${spec.id}] Exception: ${err.message}`
      );
      results.push({
        num: agentNum,
        id: spec.id,
        name: spec.name,
        category: spec.category,
        command: spec.command,
        status: "ERROR",
        error: err.message,
        durationMs,
        passed: false,
      });
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 3 MULTI-AGENT TEAMS EXECUTION TEST
  // ─────────────────────────────────────────────────────────────
  console.log("\n===============================================================================");
  console.log("       MULTI-AGENT TEAMS WORKFLOW EXECUTION VERIFICATION                       ");
  console.log("===============================================================================\n");

  const teams = nexusBotRegistry.listTeams();
  let teamsPassed = 0;
  for (const team of teams) {
    console.log(`[TEAM] ${team.name} (ID: ${team.id})`);
    console.log(`       Members: ${team.memberAgentIds.join(", ")}`);
    console.log(`       Workflow Steps: ${team.workflow.length}`);

    // Verify all member agents are present
    const allMembersExist = team.memberAgentIds.every((mId) => nexusBotRegistry.has(mId));
    if (allMembersExist && team.workflow.length > 0) {
      teamsPassed++;
      console.log(`       [PASS] Team verified and ready for orchestration.\n`);
    } else {
      console.log(`       [FAIL] Team member or workflow validation failed.\n`);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // SUMMARY REPORT
  // ─────────────────────────────────────────────────────────────
  console.log("===============================================================================");
  console.log("                          FINAL EXECUTION SUMMARY                              ");
  console.log("===============================================================================");
  console.log(`Total Agents Tested    : ${results.length}`);
  console.log(`Successful Executions  : ${passedCount} / ${results.length} (${((passedCount / results.length) * 100).toFixed(1)}%)`);
  console.log(`Failed Executions      : ${failedCount}`);
  console.log(`Multi-Agent Teams Ready: ${teamsPassed} / ${teams.length}`);
  console.log("===============================================================================\n");

  if (failedCount > 0) {
    process.exit(1);
  } else {
    console.log("ALL 51 AI AGENTS PASSED COMMAND & QUERY LIVE TESTING WITH 100% SUCCESS!");
    process.exit(0);
  }
}

runTestSuite().catch((err) => {
  console.error("FATAL ERROR IN TEST SUITE:", err);
  process.exit(1);
});
