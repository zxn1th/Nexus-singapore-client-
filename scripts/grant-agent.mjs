import { grantAgentEntitlement } from "../lib/workspaces/agent.service";
import { nexusDb } from "../lib/auth/db";

async function main() {
  const args = process.argv.slice(2);
  let workspaceId = "";
  let agentKey = "";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--workspace" && args[i + 1]) {
      workspaceId = args[++i];
    } else if (arg.startsWith("--workspace=")) {
      workspaceId = arg.split("=")[1];
    } else if (arg === "--agent" && args[i + 1]) {
      agentKey = args[++i];
    } else if (arg.startsWith("--agent=")) {
      agentKey = arg.split("=")[1];
    }
  }

  if (!workspaceId || !agentKey) {
    console.error("Usage: npm run nexus:grant-agent -- --workspace <workspaceId> --agent <agentKey>");
    process.exit(1);
  }

  try {
    const entitlement = await grantAgentEntitlement(
      workspaceId,
      agentKey,
      "cli-admin",
      "Granted via CLI admin tool"
    );
    console.log(`[SUCCESS] Entitlement granted:`);
    console.log(`- Workspace ID: ${entitlement.workspaceId}`);
    console.log(`- Agent Definition ID: ${entitlement.agentDefinitionId}`);
    console.log(`- Status: ${entitlement.status}`);
    console.log(`- Source: ${entitlement.source}`);
  } catch (error) {
    console.error(`[ERROR] Failed to grant entitlement:`, error.message);
    process.exit(1);
  } finally {
    await nexusDb.$disconnect();
  }
}

main();
