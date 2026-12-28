import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { toolRegistry } from "../lib/ai/tools/registry.ts";
import { prisma } from "../lib/prisma.ts";
import { filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access.ts";
import { runAgent } from "../lib/nexus/execution/agent-runner.ts";
import { nexusBotRegistry } from "../lib/nexus/nexusbot/index.ts";
import { NexusBotParallelScheduler } from "../lib/nexus/nexusbot/scheduler.ts";
import { agentReachService } from "../lib/nexus/social/agent-reach/agent-reach-service.ts";

process.env.AI_PROVIDER = "deterministic";
process.env.NEXUS_ALLOW_DETERMINISTIC = "1";

const user = await prisma.user.create({
  data: {
    firebaseUid: "fb_agents_test",
    email: "agents@nexus.test",
    accessStatus: "ACTIVE",
    trialStartedAt: new Date(),
    trialEndsAt: new Date(Date.now() + 60_000),
  },
});
const workspace = await prisma.workspace.create({
  data: { name: "Agents Test Workspace", slug: "agents-test", type: "BUSINESS", ownerId: user.id },
});
const agentInput = { userId: user.id, workspaceId: workspace.id, task: "Say hello." };
const workspaceContext = {
  workspaceId: workspace.id,
  workspaceName: workspace.name,
  workspaceType: workspace.type,
  region: "Singapore",
  timezone: "Asia/Singapore",
  currency: "SGD",
  locale: "en-SG",
};

const agents = nexusBotRegistry.listAgents();
const teams = nexusBotRegistry.listTeams();
assert(agents.length >= 51, "All catalogue contacts should remain registered");
assert(teams.length >= 3, "All named teams should remain registered");

for (const agent of agents) {
  assert(agent.instructions.length > 30 && agent.capabilities.length > 0, agent.id + " declares its role");
  assert(agent.inputSchema && agent.outputSchema && typeof agent.execute === "function", agent.id + " has an execution contract");
  for (const key of agent.requiredTools) assert(toolRegistry.has(key), agent.id + " requires a registered tool: " + key);

  const result = await runAgent({
    deploymentId: "fixture-" + agent.id,
    agentKey: agent.id,
    agentName: agent.name,
    roleDescription: agent.description,
    capabilities: agent.capabilities,
    workspaceContext,
    userCommand: agentInput.task,
    userId: user.id,
  });
  assert.equal(result.status, "COMPLETED", agent.id + ": " + result.content);
  assert(result.summary.trim() && result.content.trim(), agent.id + " returned an empty result");
}
console.log(`${agents.length} agent registrations executed with the deterministic provider and an isolated workspace.`);

const byId = new Set(agents.map((agent) => agent.id));
for (const team of teams) {
  for (const id of team.memberAgentIds) assert(byId.has(id), team.id + " has an unregistered member");
  const availableSteps = new Set();
  for (const step of team.workflow) {
    assert(!availableSteps.has(step.stepId), team.id + " has duplicate workflow step " + step.stepId);
    assert((step.dependsOn ?? []).every((dependency) => availableSteps.has(dependency)), team.id + " has a missing or out-of-order dependency");
    availableSteps.add(step.stepId);
  }
  const result = await team.execute(agentInput);
  assert.equal(result.status, "COMPLETED", team.id + ": " + result.content);
  assert(result.deliverables?.length, team.id + " should produce a team deliverable");
}
console.log(`${teams.length} teams executed with their actual member agents.`);

const travel = nexusBotRegistry.get("nb-travel-planner");
const culinary = nexusBotRegistry.get("nb-recipe-meal-planning");
const runTravel = travel.execute;
const runCulinary = culinary.execute;
try {
  travel.execute = async () => { throw new Error("Synthetic unavailable itinerary"); };
  culinary.execute = async () => { assert.fail("A failed itinerary must block dining recommendations"); };
  const failed = await nexusBotRegistry.getTeam("nb-ai-travel-planner-team").execute(agentInput);
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.content, "Synthetic unavailable itinerary");
} finally {
  travel.execute = runTravel;
  culinary.execute = runCulinary;
}

const runResearch = agentReachService.executeResearch;
try {
  agentReachService.executeResearch = async () => { throw new Error("Synthetic research outage"); };
  const result = await nexusBotRegistry.get("nexus-social-media").execute({
    ...agentInput, task: "Research current public discussion about calendars.",
  });
  assert.equal(result.status, "FAILED");
  assert.doesNotMatch(result.content, /https?:\/\//, "An outage must not create fabricated source URLs");
} finally {
  agentReachService.executeResearch = runResearch;
}

const githubTools = ["github.list_commits", "github.get_file", "github.create_issue"];
assert.deepEqual(filterConnectorToolKeysForRole("nb-commit-archaeologist", githubTools), githubTools.slice(0, 2));
assert.deepEqual(filterConnectorToolKeysForRole("nb-dependency-doctor", githubTools), [githubTools[1]]);

const scheduler = new NexusBotParallelScheduler();
let inFlight = 0;
let peak = 0;
const executed = [];
nexusBotRegistry.register({
  ...nexusBotRegistry.get("general"),
  id: "fixture-scheduler-agent",
  async execute(input) {
    executed.push(input.task);
    try {
      peak = Math.max(peak, ++inFlight);
      await delay(5, undefined, { signal: input.signal });
      return { status: "COMPLETED", summary: input.task, content: input.task };
    } finally {
      inFlight--;
    }
  },
});
const task = (id, settings = {}) => ({ subtaskId: id, task: id, agentId: "fixture-scheduler-agent", ...settings });
const batch = (tasks, options) => scheduler.executeBatch({ ...agentInput, goal: "Fixture scheduler run", tasks }, options);

const load = await batch(Array.from({ length: 50 }, (_, i) => task("load-" + i)), { maxConcurrency: 10 });
assert.equal(load.status, "COMPLETED");
assert.equal(load.completedSubtasks, 50);
assert.equal(peak, 10);

const mixed = await batch([
  task("child", { dependsOn: ["missing-agent"] }),
  task("missing-agent", { agentId: "fixture-unknown-agent" }),
  task("independent"),
]);
assert.equal(mixed.status, "PARTIAL_SUCCESS");
assert.equal(mixed.completedSubtasks, 3);
assert.deepEqual(mixed.children.map((child) => child.status), ["CANCELLED", "FAILED", "COMPLETED"]);

const failFast = await batch([
  task("fast-failure", { agentId: "fixture-unknown-agent" }),
  task("must-not-start"),
], { maxConcurrency: 1, stopOnFirstFailure: true });
assert.equal(failFast.status, "FAILED");
assert(!executed.includes("must-not-start"));

const timedOut = await batch([task("timeout")], { timeoutMs: 1 });
assert.equal(timedOut.children[0].status, "FAILED");
assert.match(timedOut.children[0].error, /time limit/);

const cycle = await batch([task("a", { dependsOn: ["b"] }), task("b", { dependsOn: ["a"] })]);
assert(cycle.children.every((child) => child.status === "FAILED"));
await assert.rejects(batch([task("dup"), task("dup")]), /unique/);
for (let i = 0; i < 16; i++) await batch([]);
assert.equal(scheduler.getParentRun(load.id), undefined);

await prisma.$disconnect();
console.log("Passed dependency ordering, failure isolation, fail-fast cancellation, timeout, concurrency, and run retention checks.");
