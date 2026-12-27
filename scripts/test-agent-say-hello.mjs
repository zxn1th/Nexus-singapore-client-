import { runAgent } from "../lib/nexus/execution/agent-runner.ts";

async function main() {
  console.log("Testing runAgent with prompt: 'Say hello and state your name.'");
  const startTime = Date.now();
  const res = await runAgent({
    deploymentId: "cmv6zij8b000dw1gowue8vabw",
    agentKey: "general",
    agentName: "NEXUS General",
    roleDescription: "Nexus General Operations Agent",
    capabilities: ["general", "operational_task"],
    workspaceContext: {
      workspaceId: "cmuzt2nc00001w1qcua4ui6oq",
      workspaceName: "Personal Workspace",
      workspaceType: "PERSONAL",
    },
    userCommand: "Say hello and state your name.",
    userId: "cmuzrs3qk0000w1hoaxssoxqk",
  });
  const latency = Date.now() - startTime;
  console.log(`Execution completed in ${latency}ms`);
  console.log("Result Status:", res.status);
  console.log("Result Summary:", res.summary);
  console.log("Result Content:\n", res.content);

  console.log("\nTesting runAgent with prompt: 'What time is it in this workspace?'");
  const res2 = await runAgent({
    deploymentId: "cmv6zij8b000dw1gowue8vabw",
    agentKey: "general",
    agentName: "NEXUS General",
    roleDescription: "Nexus General Operations Agent",
    capabilities: ["general", "operational_task"],
    workspaceContext: {
      workspaceId: "cmuzt2nc00001w1qcua4ui6oq",
      workspaceName: "Personal Workspace",
      workspaceType: "PERSONAL",
    },
    userCommand: "What time is it in this workspace?",
    userId: "cmuzrs3qk0000w1hoaxssoxqk",
  });
  console.log("Result 2 Status:", res2.status);
  console.log("Result 2 Summary:", res2.summary);
  console.log("Result 2 Content:\n", res2.content);
}

main().catch(console.error);
