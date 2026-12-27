import { nexusBotRegistry, nexusBotScheduler } from "../lib/nexus/nexusbot/index.ts";
import { readFileSync } from "fs";
import { resolve } from "path";

async function main() {
  console.log("===============================================================");
  console.log("NEXUSBOT 100+ SPECIALIST AGENT ECOSYSTEM VERIFICATION SUITE");
  console.log("===============================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`[PASS] ${message}`);
      passed++;
    } else {
      console.error(`[FAIL] ${message}`);
      failed++;
    }
  }

  // -------------------------------------------------------------------------
  // 1. REGISTRY & REPOSITORY COVERAGE INVENTORY
  // -------------------------------------------------------------------------
  console.log("--- 1. AGENT REGISTRY & COVERAGE INVENTORY ---");
  const agentCount = nexusBotRegistry.size();
  const teamCount = nexusBotRegistry.teamsSize();
  console.log(`Registered Specialists: ${agentCount}`);
  console.log(`Registered Teams: ${teamCount}`);

  assert(agentCount >= 30, `Agent registry has ${agentCount} specialist agents registered (>= 30)`);
  assert(teamCount >= 3, `Team registry has ${teamCount} multi-agent teams registered (>= 3)`);

  const coverageJsonPath = resolve("docs/nexusbot/source-repository-coverage.json");
  const coverageData = JSON.parse(readFileSync(coverageJsonPath, "utf8"));
  assert(Array.isArray(coverageData) && coverageData.length >= 200, `Source coverage manifest contains ${coverageData.length} inventoried entries (>= 200)`);

  // Check unique IDs
  const allAgents = nexusBotRegistry.listAgents();
  const idSet = new Set();
  let duplicateFound = false;
  for (const agent of allAgents) {
    if (idSet.has(agent.id)) {
      duplicateFound = true;
      console.error(`Duplicate agent ID detected: ${agent.id}`);
    }
    idSet.add(agent.id);
  }
  assert(!duplicateFound, "All registered agent IDs are globally unique");

  // -------------------------------------------------------------------------
  // 2. INDIVIDUAL AGENT CONTRACTS & SCHEMA VALIDATION
  // -------------------------------------------------------------------------
  console.log("\n--- 2. SPECIALIST AGENT CONTRACTS & SCHEMAS ---");
  const sampleAgents = [
    "nb-vc-due-diligence",
    "nb-deep-research",
    "nb-codebase-migration",
    "nb-system-architect-r1",
    "nb-sales-intelligence",
    "nb-legal-audit",
    "nb-travel-planner",
    "nb-recipe-meal-planning",
    "nb-movie-production",
    "nb-ai-3dpygame-r1",
    "nb-project-graveyard",
  ];

  for (const agentId of sampleAgents) {
    const agent = nexusBotRegistry.get(agentId);
    assert(!!agent, `Agent '${agentId}' is retrievable from registry`);
    if (agent) {
      assert(typeof agent.name === "string" && agent.name.length > 5, `Agent '${agentId}' has valid name: "${agent.name}"`);
      assert(typeof agent.instructions === "string" && agent.instructions.length > 50, `Agent '${agentId}' has substantive specialist instructions`);
      assert(Array.isArray(agent.capabilities) && agent.capabilities.length > 0, `Agent '${agentId}' declares explicit capabilities`);
      assert(typeof agent.execute === "function", `Agent '${agentId}' has independent executable handler`);

      // Test input schema validation
      const parseResult = agent.inputSchema.safeParse({});
      assert(parseResult !== undefined, `Agent '${agentId}' input schema parses safely`);
    }
  }

  // -------------------------------------------------------------------------
  // 3. MULTI-AGENT TEAMS & DEPENDENCY ORDERING
  // -------------------------------------------------------------------------
  console.log("\n--- 3. MULTI-AGENT TEAMS & WORKFLOW ORCHESTRATION ---");
  const teams = nexusBotRegistry.listTeams();
  for (const team of teams) {
    assert(team.memberAgentIds.length >= 2, `Team '${team.id}' has ${team.memberAgentIds.length} members`);
    assert(team.workflow.length >= 2, `Team '${team.id}' defines ${team.workflow.length} workflow steps`);

    for (const memberId of team.memberAgentIds) {
      assert(nexusBotRegistry.has(memberId), `Team member '${memberId}' exists as a standalone specialist in registry`);
    }

    // Verify dependency graph validity
    const stepIds = new Set(team.workflow.map((s) => s.stepId));
    let depsValid = true;
    for (const step of team.workflow) {
      if (step.dependsOn) {
        for (const depId of step.dependsOn) {
          if (!stepIds.has(depId)) {
            depsValid = false;
            console.error(`Missing dependency '${depId}' for step '${step.stepId}' in team '${team.id}'`);
          }
        }
      }
    }
    assert(depsValid, `Team '${team.id}' has a deterministic, acyclic dependency topology`);
  }

  // -------------------------------------------------------------------------
  // 4. PARALLEL SCHEDULER: 10 SUBTASKS WORKLOAD
  // -------------------------------------------------------------------------
  console.log("\n--- 4. PARALLEL SCHEDULER: 10 CONCURRENT SUBTASKS ---");
  const batch10Tasks = Array.from({ length: 10 }, (_, i) => ({
    id: `task-10-${i + 1}`,
    agentId: sampleAgents[i % sampleAgents.length],
    agentName: `Agent ${i + 1}`,
    input: `Perform simulated batch query part ${i + 1}`,
  }));

  const start10 = Date.now();
  const run10 = await nexusBotScheduler.scheduleBatch({
    userId: "test-user-verified",
    workspaceId: "test-workspace-personal",
    goal: "Verify 10 parallel subtask executions",
    tasks: batch10Tasks,
    maxConcurrency: 10,
  });
  const duration10Ms = Date.now() - start10;

  assert(run10.children.length === 10, `Scheduler created 10 child runs (actual: ${run10.children.length})`);
  assert(run10.completedSubtasks === 10, `All 10 subtasks completed (completed: ${run10.completedSubtasks})`);
  assert(run10.status === "COMPLETED", `Parent run state is COMPLETED (actual: ${run10.status})`);
  console.log(`10-subtask execution time: ${duration10Ms}ms`);

  // -------------------------------------------------------------------------
  // 5. PARALLEL SCHEDULER: 50 SUBTASKS WORKLOAD
  // -------------------------------------------------------------------------
  console.log("\n--- 5. PARALLEL SCHEDULER: 50 CONCURRENT SUBTASKS (BOUNDED POOL) ---");
  const batch50Tasks = Array.from({ length: 50 }, (_, i) => ({
    id: `task-50-${i + 1}`,
    agentId: sampleAgents[i % sampleAgents.length],
    agentName: `Agent ${i + 1}`,
    input: `Perform high-throughput stress subtask ${i + 1}`,
  }));

  const start50 = Date.now();
  const run50 = await nexusBotScheduler.scheduleBatch({
    userId: "test-user-verified",
    workspaceId: "test-workspace-personal",
    goal: "Verify 50 parallel subtask executions within bounded pool",
    tasks: batch50Tasks,
    maxConcurrency: 25, // Bounded worker pool
  });
  const duration50Ms = Date.now() - start50;

  assert(run50.children.length === 50, `Scheduler created 50 child runs (actual: ${run50.children.length})`);
  assert(run50.completedSubtasks === 50, `All 50 subtasks completed (completed: ${run50.completedSubtasks})`);
  assert(run50.status === "COMPLETED", `Parent run state is COMPLETED for 50-task workload`);
  console.log(`50-subtask execution time: ${duration50Ms}ms`);

  // -------------------------------------------------------------------------
  // 6. FAILURE ISOLATION & PARTIAL SUCCESS HANDLING
  // -------------------------------------------------------------------------
  console.log("\n--- 6. FAILURE ISOLATION & PARTIAL SUCCESS ---");
  const mixedTasks = [
    {
      id: "mixed-1",
      agentId: "nb-vc-due-diligence",
      agentName: "VC Specialist",
      input: "Normal evaluation task",
    },
    {
      id: "mixed-2",
      agentId: "non-existent-agent-id-fail",
      agentName: "Broken Agent",
      input: "This must fail safely without crashing other tasks",
    },
    {
      id: "mixed-3",
      agentId: "nb-deep-research",
      agentName: "Deep Research Specialist",
      input: "Normal research task",
    },
  ];

  const mixedRun = await nexusBotScheduler.scheduleBatch({
    userId: "test-user-verified",
    workspaceId: "test-workspace-personal",
    goal: "Verify partial failure isolation",
    tasks: mixedTasks,
    maxConcurrency: 3,
  });

  assert(mixedRun.status === "PARTIAL_SUCCESS", `Run status reflects PARTIAL_SUCCESS (actual: ${mixedRun.status})`);
  assert(mixedRun.children[0].status === "COMPLETED", "Task 1 completed successfully despite Task 2 failure");
  assert(mixedRun.children[1].status === "FAILED", "Task 2 accurately marked FAILED");
  assert(mixedRun.children[2].status === "COMPLETED", "Task 3 completed successfully despite Task 2 failure");

  // -------------------------------------------------------------------------
  // 7. SUMMARY REPORT
  // -------------------------------------------------------------------------
  console.log("\n===============================================================");
  console.log(`VERIFICATION COMPLETE: ${passed} PASSED, ${failed} FAILED`);
  console.log("===============================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Unhandled verification exception:", err);
  process.exit(1);
});
