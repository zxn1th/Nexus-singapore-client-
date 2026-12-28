import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { connectorRegistry } from "../lib/nexus/connectors/registry";
import { prisma } from "../lib/prisma";
import { CONNECTOR_DOCS } from "../lib/nexus/connectors/docs/connector-docs";
import { connectorService } from "../lib/nexus/connectors/service";
import { resolveConnectorToolAccess, filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access";
import { dedupeConnectionsByAccount } from "../lib/nexus/connectors/connection-dedupe";
import { ensurePersonalWorkspace } from "../lib/workspaces/workspace.service";

async function runConnectorsSuite() {
  console.log("\n============================================================");
  console.log("NEXUS — 18 CONNECTORS & SETUP DOCS VERIFICATION");
  console.log("============================================================\n");

  // 1. Check registry discoverability
  console.log("1. Inspecting ConnectorRegistry discovered connectors...");
  const allConnectors = connectorRegistry.list();
  const activeConnectors = connectorRegistry.listActive();

  console.log(`   Discovered ${allConnectors.length} total connectors (${activeConnectors.length} ACTIVE/BETA).`);
  assert(allConnectors.length >= 18, "Must discover all 18 individual connectors");

  // Expected real active connectors
  const allExpectedKeys = [
    "google_gmail",
    "google_calendar",
    "google_drive",
    "github",
    "slack",
    "notion",
    "xero",
    "stripe",
    "hubspot",
    "shopify",
    "telegram",
    "twilio",
    "microsoft_365",
    "whatsapp_business",
    "public_weather",
    "public_fx",
    "public_browser",
    "public_wikipedia",
  ];

  for (const key of allExpectedKeys) {
    const conn = connectorRegistry.get(key);
    assert(conn, `Connector '${key}' must exist in registry`);
    assert.equal(conn.status, "ACTIVE", `Connector '${key}' must be ACTIVE`);
    const tools = conn.listTools();
    assert(tools.length > 0, `Connector '${key}' must expose real tools`);
    console.log(`   ✓ Active & Working: ${conn.name} (${key}) — ${tools.length} real tools`);
  }

  // 2. Check Documentation Guides for all 18 connectors
  console.log("\n2. Inspecting Setup Documentation Guides (CONNECTOR_DOCS)...");
  for (const key of allExpectedKeys) {
    const doc = CONNECTOR_DOCS[key];
    assert(doc, `Setup documentation must exist for '${key}'`);
    assert(doc.quickSteps.length > 0, `Documentation for '${key}' must have step-by-step instructions`);
    assert(doc.portalUrl, `Documentation for '${key}' must have developer portal link`);
    console.log(`   ✓ Setup Doc: ${doc.name} — ${doc.quickSteps.length} steps, Portal: ${doc.portalName}`);
  }

  // 3. Database Idempotent Seeding
  console.log("\n3. Testing database definition seeding...");
  await connectorRegistry.seedDefinitions();
  const dbDefinitions = await prisma.connectorDefinition.findMany();
  assert(dbDefinitions.length >= 18, "Database must contain all 18 seeded definitions");
  console.log(`   ✓ Verified ${dbDefinitions.length} definitions seeded in SQLite database.`);

  // 4. Live Public Weather Connector Test
  console.log("\n4. Testing Live Weather Connector (Open-Meteo verified telemetry)...");
  const weather = connectorRegistry.get("public_weather");
  assert(weather, "Weather connector must exist");

  const weatherTest = await weather.testConnection({}, {});
  assert(weatherTest.success, "Weather connection test must succeed");
  console.log(`   ✓ Live health check: ${weatherTest.message} (${weatherTest.latencyMs}ms)`);

  const weatherResult = await weather.executeTool(
    "weather.current",
    {
      workspaceId: "ws_test",
      userId: "usr_test",
      connectionId: "conn_test",
      credentials: {},
    },
    { city: "Singapore" }
  );

  assert.equal(weatherResult.success, true, "Current weather tool must succeed");
  assert(weatherResult.data, "Weather tool must return data");
  const wData = weatherResult.data;
  console.log(`   ✓ Real weather data for Singapore: ${wData.temperatureCelsius}°C, Humidity: ${wData.relativeHumidityPercent}%`);
  assert(typeof wData.temperatureCelsius === "number", "Temperature must be a number");
  assert.equal(wData.isUntrustedExternalData, true, "External content must be marked untrusted data");

  // Forecast tool test
  const forecastResult = await weather.executeTool(
    "weather.forecast",
    {
      workspaceId: "ws_test",
      userId: "usr_test",
      connectionId: "conn_test",
      credentials: {},
    },
    { city: "Singapore", days: 3 }
  );
  assert.equal(forecastResult.success, true, "Forecast tool must succeed");
  assert.equal(forecastResult.data.forecast.length, 3, "Must return 3-day forecast");
  console.log(`   ✓ 3-day forecast returned: ${forecastResult.data.forecast.map((d) => `${d.date}: ${d.maxTempCelsius}°C`).join(", ")}`);

  // 5. Live FX Currency Connector Test
  console.log("\n5. Testing Live FX Currency Connector (Frankfurter / ECB rates)...");
  const fx = connectorRegistry.get("public_fx");
  assert(fx, "FX connector must exist");

  const fxTest = await fx.testConnection({}, {});
  assert(fxTest.success, "FX connection test must succeed");
  console.log(`   ✓ Live health check: ${fxTest.message} (${fxTest.latencyMs}ms)`);

  const fxRateResult = await fx.executeTool(
    "fx.get_rate",
    {
      workspaceId: "ws_test",
      userId: "usr_test",
      connectionId: "conn_test",
      credentials: {},
    },
    { from: "SGD", to: ["USD", "EUR", "MYR"] }
  );
  assert.equal(fxRateResult.success, true, "FX get_rate tool must succeed");
  console.log(`   ✓ Live SGD exchange rates: 1 SGD = ${fxRateResult.data.rates.USD} USD, ${fxRateResult.data.rates.EUR} EUR`);

  const fxConvertResult = await fx.executeTool(
    "fx.convert",
    {
      workspaceId: "ws_test",
      userId: "usr_test",
      connectionId: "conn_test",
      credentials: {},
    },
    { amount: 100, from: "SGD", to: "USD" }
  );
  assert.equal(fxConvertResult.success, true, "FX convert tool must succeed");
  console.log(`   ✓ 100 SGD = ${fxConvertResult.data.convertedAmount} USD (Rate: ${fxConvertResult.data.impliedRate})`);

  // 6. Connector Tool Registry Bridge Check
  console.log("\n6. Testing ToolRegistry integration...");
  const { toolRegistry } = await import("../lib/ai/tools/registry");
  const gmailSearch = toolRegistry.get("gmail.search_messages");
  const calendarList = toolRegistry.get("calendar.list_events");
  const githubSearch = toolRegistry.get("github.search_code");
  const slackPost = toolRegistry.get("slack.post_message");
  const notionSearch = toolRegistry.get("notion.search");
  const xeroInvoices = toolRegistry.get("xero.list_invoices");
  const browserSearch = toolRegistry.get("browser.search");
  const browserFetch = toolRegistry.get("browser.fetch_page");
  const wikiSearch = toolRegistry.get("wikipedia.search");

  assert(gmailSearch, "ToolRegistry must have gmail.search_messages");
  assert(calendarList, "ToolRegistry must have calendar.list_events");
  assert(githubSearch, "ToolRegistry must have github.search_code");
  assert(slackPost, "ToolRegistry must have slack.post_message");
  assert(notionSearch, "ToolRegistry must have notion.search");
  assert(xeroInvoices, "ToolRegistry must have xero.list_invoices");
  assert(browserSearch, "ToolRegistry must have browser.search");
  assert(browserFetch, "ToolRegistry must have browser.fetch_page");
  assert(wikiSearch, "ToolRegistry must have wikipedia.search");
  console.log("   ✓ All connector tools successfully bridged into unified ToolRegistry.");

  // 7. Reconnect upsert, per-agent connector access and duplicate display
  console.log("\n7. Testing reconnect upsert, per-agent access and duplicate collapse...");
  const dedupeInput = [
    { id: "a", connectorKey: "google_drive", accountIdentifier: "Owner@Example.com", status: "ERROR" },
    { id: "b", connectorKey: "google_drive", accountIdentifier: "owner@example.com", status: "CONNECTED" },
    { id: "c", connectorKey: "google_gmail", accountIdentifier: "owner@example.com", status: "CONNECTED" },
    { id: "d", connectorKey: "telegram", accountIdentifier: null, status: "CONNECTED" },
    { id: "e", connectorKey: "telegram", accountIdentifier: null, status: "CONNECTED" },
  ];
  assert.deepEqual(
    dedupeConnectionsByAccount(dedupeInput).map((c) => c.id),
    ["b", "c", "d", "e"],
    "Same connector + account collapses to one (CONNECTED wins); rows without an account are kept"
  );
  assert.equal(dedupeInput.length, 5, "Dedupe must not mutate its input");
  console.log("   ✓ Duplicate rows for one account display once; distinct accounts stay separate.");

  const stamp = Date.now();
  const userId = `verify-connectors-${stamp}`;
  await prisma.user.create({
    data: {
      id: userId,
      firebaseUid: `fb-${userId}`,
      email: `${userId}@nexus.internal`,
      displayName: "Connector Verifier",
      accountStatus: "ACTIVE",
    },
  });
  const workspace = await ensurePersonalWorkspace(userId);
  try {
    const driveAccount = `drive-${stamp}@example.com`;
    const first = await connectorService.saveConnection({
      workspaceId: workspace.id,
      connectorKey: "google_drive",
      connectedByUserId: userId,
      displayName: `Google Drive (${driveAccount})`,
      credentials: { accessToken: "test-access-1", refreshToken: "test-refresh-1" },
      accountIdentifier: driveAccount,
    });
    const reconnect = await connectorService.saveConnection({
      workspaceId: workspace.id,
      connectorKey: "google_drive",
      connectedByUserId: userId,
      displayName: `Google Drive (${driveAccount})`,
      credentials: { accessToken: "test-access-2" },
      accountIdentifier: driveAccount,
    });
    assert.equal(reconnect.id, first.id, "Reconnecting the same account must update the existing row");
    const driveRows = await prisma.connectorConnection.count({
      where: { workspaceId: workspace.id, accountIdentifier: driveAccount },
    });
    assert.equal(driveRows, 1, "Reconnect must not create a second row");
    const creds = await connectorService.getDecryptedCredentials(first.id);
    assert.equal(creds.accessToken, "test-access-2", "Reconnect must store the new access token");
    assert.equal(creds.refreshToken, "test-refresh-1", "Reconnect without a refresh token keeps the stored one");
    console.log("   ✓ Reconnecting the same Drive account updates one row and keeps its refresh token.");

    const otherAccount = await connectorService.saveConnection({
      workspaceId: workspace.id,
      connectorKey: "google_drive",
      connectedByUserId: userId,
      displayName: "Google Drive (second account)",
      credentials: { accessToken: "test-access-3" },
      accountIdentifier: `drive-other-${stamp}@example.com`,
    });
    assert.notEqual(otherAccount.id, first.id, "A different account must get its own row");
    const github = await connectorService.saveConnection({
      workspaceId: workspace.id,
      connectorKey: "github",
      connectedByUserId: userId,
      displayName: "GitHub (verifier)",
      credentials: { accessToken: "test-gh" },
      accountIdentifier: `verifier-${stamp}`,
    });
    console.log("   ✓ A second Drive account and a GitHub account each get their own row.");

    const codeAccess = await resolveConnectorToolAccess({
      workspaceId: workspace.id,
      agentDeploymentId: `verify-no-permission-rows-${stamp}`,
      agentKey: "code",
    });
    const codeConnectionIds = codeAccess.connections.map((c) => c.connectionId);
    assert(codeConnectionIds.includes(github.id), "Code agent must see GitHub");
    assert(!codeConnectionIds.includes(first.id), "Code agent must not see Google Drive");
    assert(
      codeAccess.connections.every((c) => c.toolKeys.length > 0 && c.toolKeys.every((k) => codeAccess.toolKeys.includes(k))),
      "Per-connection tool keys must be a subset of the role-filtered tool keys"
    );

    const filesAccess = await resolveConnectorToolAccess({
      workspaceId: workspace.id,
      agentDeploymentId: `verify-no-permission-rows-${stamp}`,
      agentKey: "files",
    });
    const filesConnectionIds = filesAccess.connections.map((c) => c.connectionId);
    assert(filesConnectionIds.includes(first.id), "Files agent must see Google Drive");
    assert(!filesConnectionIds.includes(github.id), "Files agent must not see GitHub");
    assert(
      filesAccess.connections.every((c) => c.connectionId !== "public_virtual"),
      "Public no-auth connectors are not listed as workspace connections"
    );
    console.log("   ✓ Per-agent connection access follows the runtime role filter (code → GitHub, files → Drive).");
  } finally {
    await prisma.connectorConnection.deleteMany({ where: { workspaceId: workspace.id } });
    await prisma.workspaceMember.deleteMany({ where: { workspaceId: workspace.id } });
    await prisma.workspaceSettings.deleteMany({ where: { workspaceId: workspace.id } });
    await prisma.workspace.deleteMany({ where: { id: workspace.id } });
    await prisma.user.deleteMany({ where: { id: userId } });
  }

  // 8. Every authenticated connector is role-gated
  console.log("\n8. Testing role rules for every signed-in connector...");
  const publicToolKeys = new Set(
    ["public_browser", "public_wikipedia", "public_weather", "public_fx"].flatMap((k) =>
      connectorRegistry.get(k).listTools().map((t) => t.key)
    )
  );
  const signedInToolKeys = connectorRegistry
    .list()
    .filter((a) => a.authType !== "NO_AUTH")
    .flatMap((a) => a.listTools().map((t) => t.key));
  for (const offRoleAgent of ["nb-ai-tic-tac-toe-agent", "nb-ai-chess-agent", "nb-teaching-agent"]) {
    assert.deepEqual(
      filterConnectorToolKeysForRole(offRoleAgent, signedInToolKeys),
      [],
      `${offRoleAgent} must not receive any signed-in connector tools`
    );
  }
  const mcpTools = connectorRegistry.get("mcp_server").listTools();
  assert.deepEqual(mcpTools.map((tool) => tool.key).sort(), ["mcp.call_tool", "mcp.list_tools"]);
  assert(mcpTools.every((tool) => tool.requiresAgentGrant), "MCP tools require explicit grants");
  const mcpKeys = new Set(mcpTools.map((tool) => tool.key));
  assert.deepEqual(
    filterConnectorToolKeysForRole("general", signedInToolKeys),
    signedInToolKeys.filter((tool) => !mcpKeys.has(tool)),
    "Even the general agent has no implicit access to a remote MCP server"
  );
  assert.deepEqual(
    filterConnectorToolKeysForRole("general", signedInToolKeys, mcpKeys),
    signedInToolKeys,
    "The general agent keeps every signed-in connector tool with explicit MCP grants"
  );
  assert.deepEqual(
    filterConnectorToolKeysForRole("code", [...mcpKeys], new Set(["mcp.list_tools"])),
    ["mcp.list_tools"],
    "Granting access to the MCP list does not permit remote execution"
  );
  assert.deepEqual(filterConnectorToolKeysForRole("nexus_help", [...mcpKeys], mcpKeys), [],
    "A narrow role cannot exceed its fixed list through a grant");
  const toolsFor = (agentKey) =>
    new Set(filterConnectorToolKeysForRole(agentKey, signedInToolKeys).map((k) => k.split(".")[0]));
  assert.deepEqual([...toolsFor("code")].sort(), ["github"], "Code agent gets GitHub only");
  assert(toolsFor("finance").has("xero") && toolsFor("finance").has("stripe"), "Finance gets Xero and Stripe");
  assert(!toolsFor("finance").has("hubspot") && !toolsFor("finance").has("slack"), "Finance does not get CRM or chat");
  assert(toolsFor("sales").has("hubspot") && toolsFor("sales").has("shopify"), "Sales gets HubSpot and Shopify");
  assert(!toolsFor("sales").has("xero"), "Sales does not get accounting");
  assert(toolsFor("communication").has("slack") && toolsFor("communication").has("whatsapp"), "Communication gets Slack and WhatsApp");
  assert(toolsFor("files").has("notion") && toolsFor("files").has("microsoft"), "Files gets Notion and Microsoft 365");
  assert(
    filterConnectorToolKeysForRole("nb-ai-tic-tac-toe-agent", [...publicToolKeys]).length === publicToolKeys.size,
    "Public research tools (browser, Wikipedia, weather, FX) stay available to every agent"
  );
  console.log("   ✓ Off-role agents get no signed-in connectors; business connectors reach matching roles only.");

  console.log("\n============================================================");
  console.log("SUCCESS: All 18 separated connectors & docs tests PASSED (8/8)");
  console.log("============================================================\n");
}

runConnectorsSuite().catch((err) => {
  console.error("Connector test suite failed:", err);
  process.exit(1);
});
