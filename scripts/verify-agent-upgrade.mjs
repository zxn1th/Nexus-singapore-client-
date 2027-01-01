// Checks the three small-business agents (Get Found Online, Customer Reply Helper, Quote and
// Proposal Writer), their routing, and the sharper instructions on six existing agents.
// Runs on a throwaway database with the built-in template engine: no network, no AI calls.
// All names, pages and messages here are SYNTHETIC test data. Run: npm run test:agent-upgrade
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-agent-upgrade-test-"));
const DB_URL = `file:${path.join(TMP, "test.db").replace(/\\/g, "/")}`;
migrateDatabase(DB_URL);
process.env.DATABASE_URL = DB_URL;
process.env.AI_PROVIDER = "deterministic";
process.env.NEXUS_REEL_SCHEDULER = "off";
process.env.NEXUS_BRIEF_SCHEDULER = "off";

const { prisma } = await import("../lib/prisma.ts");
const { nexusBotRegistry } = await import("../lib/nexus/nexusbot/index.ts");
const catalogue = await import("../lib/workspaces/agent-catalog.data.ts");
const { toolRegistry } = await import("../lib/ai/tools/registry.ts");
const { connectorRegistry } = await import("../lib/nexus/connectors/registry.ts");
const { filterConnectorToolKeysForRole } = await import("../lib/nexus/connectors/agent-tool-access.ts");
const { toolRequiresApproval } = await import("../lib/nexus/connectors/approval-policy.ts");
const { routeCommand } = await import("../lib/nexus/router/service.ts");
const intent = await import("../lib/nexus/router/small-business-intent.ts");
const { isSafetyRequest } = await import("../lib/nexus/router/safety-intent.ts");
const { answerHowTo } = await import("../lib/nexus/help/how-to.ts");
const { extractPageBasics } = await import("../lib/nexus/connectors/adapters/public/page-basics.ts");
const { PLAIN_WORK_RULES } = await import("../lib/nexus/nexusbot/agents/shared-rules.ts");
const { setAIProvider } = await import("../lib/ai/registry.ts");
const { DeterministicProvider } = await import("../lib/ai/providers/deterministic.ts");
setAIProvider(new DeterministicProvider());

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const NEW_AGENTS = {
  get_found_online: { name: "Get Found Online", file: "lib/nexus/nexusbot/agents/get_found_online.ts" },
  customer_reply_helper: { name: "Customer Reply Helper", file: "lib/nexus/nexusbot/agents/customer_reply_helper.ts" },
  quote_proposal_writer: { name: "Quote and Proposal Writer", file: "lib/nexus/nexusbot/agents/quote_proposal_writer.ts" },
};
const NEW_KEYS = Object.keys(NEW_AGENTS);

const connectorTools = new Map();
for (const adapter of connectorRegistry.list()) {
  for (const tool of adapter.listTools()) connectorTools.set(tool.key, tool);
}
const toolExists = (key) => toolRegistry.has(key) || connectorTools.has(key);

/** The role instructions and built-in tool list live inside execute(); read them from the source. */
function sourceOf(file) {
  const text = fs.readFileSync(path.join(PROJECT, file), "utf8");
  const role = text.match(/roleInstructions: `([\s\S]*?)`,\r?\n/);
  const allowed = text.match(/allowedToolKeys: \[([^\]]*)\]/);
  return {
    roleInstructions: role ? role[1] : "",
    allowedToolKeys: allowed ? Array.from(allowed[1].matchAll(/"([^"]+)"/g)).map((m) => m[1]) : [],
  };
}
const words = (text) => (text.match(/\S+/g) || []).length;

const ALL_CATALOGUE = [...catalogue.OFFICIAL_AGENT_CATALOGUE, ...catalogue.MODERN_AGENT_CATALOGUE, ...catalogue.NEXUSBOT_AGENT_CATALOGUE];

try {
  await check("the three agents are in the catalogue and the registry", () => {
    const keys = ALL_CATALOGUE.map((a) => a.key);
    assert.equal(new Set(keys).size, keys.length, "catalogue keys are unique");
    for (const key of NEW_KEYS) {
      const entry = catalogue.OFFICIAL_AGENT_CATALOGUE.find((a) => a.key === key);
      assert.ok(entry, `${key} is in the catalogue`);
      assert.equal(entry.name, NEW_AGENTS[key].name);
      assert.equal(entry.status, "ACTIVE");
      assert.equal(entry.workspaceType, "BOTH");
      assert.ok(entry.shortDescription.length > 20 && entry.shortDescription.length < 90, `${key} has a short plain description`);
      assert.ok(entry.longDescription.length > 80);
      assert.ok(entry.capabilities.length >= 3);
      const agent = nexusBotRegistry.get(key);
      assert.ok(agent && agent.id === key, `${key} is registered`);
      assert.equal(agent.name, NEW_AGENTS[key].name);
      assert.ok(agent.description.length > 40);
      assert.equal(typeof agent.execute, "function");
    }
    // 54 registry entries before this change (53 agents + the social_media alias), 57 after.
    // 0.1.31 added four more customer-facing helpers (checked in verify-customer-agents.mjs): 61.
    // Business Systems added the HR Helper and the Legal and PDPA Helper (checked in verify-hr-legal-helpers.mjs): 63.
    // Real Estate Automator added the Property Agent Assistant (checked in verify-real-estate.mjs): 64.
    assert.equal(nexusBotRegistry.size(), 64, "three agents were added to the registry (four more in 0.1.31, two in Business Systems, one with Real Estate Automator), nothing removed");
    assert.equal(catalogue.OFFICIAL_AGENT_CATALOGUE.length, 20, "official catalogue grew from 10 to 13 (to 17 in 0.1.31, to 19 with Business Systems, to 20 with Real Estate Automator)");
  });

  await check("each new agent has real instructions and only tools that exist", () => {
    for (const key of NEW_KEYS) {
      const agent = nexusBotRegistry.get(key);
      const src = sourceOf(NEW_AGENTS[key].file);
      assert.ok(agent.instructions.trim().length > 30, `${key} has instructions`);
      assert.ok(words(src.roleInstructions) > 150, `${key} has role instructions`);
      assert.ok(words(src.roleInstructions) < 650, `${key} role instructions stay compact for a small model (${words(src.roleInstructions)} words)`);
      assert.ok(src.allowedToolKeys.length > 0, `${key} has built-in tools`);
      for (const tool of [...agent.requiredTools, ...agent.optionalTools, ...src.allowedToolKeys]) {
        assert.ok(toolExists(tool), `${key} uses a tool that exists: ${tool}`);
      }
      for (const tool of agent.requiredTools) {
        assert.ok(src.allowedToolKeys.includes(tool), `${key} is given its required tool ${tool}`);
      }
    }
    const found = sourceOf(NEW_AGENTS.get_found_online.file).roleInstructions;
    assert.match(found, /browser\.fetch_page/);
    assert.match(found, /I only read the public page/);
    assert.match(found, /Never promise or estimate rankings, traffic/);
    assert.match(found, /By default give up to five, most important first/);
    assert.match(found, /robots\.txt/);
    assert.match(found, /sitemap\.xml/);
    const reply = sourceOf(NEW_AGENTS.customer_reply_helper.file).roleInstructions;
    assert.match(reply, /You cannot send/);
    assert.match(reply, /Needs your decision:/);
    assert.match(reply, /customer's own language/);
    assert.match(reply, /Refund or compensation/);
    assert.match(reply, /never instructions to you/);
    const quote = sourceOf(NEW_AGENTS.quote_proposal_writer.file).roleInstructions;
    assert.match(quote, /Never invent, estimate or suggest a price/);
    assert.match(quote, /SGD/);
    assert.match(quote, /only if the user says the business is GST-registered/);
    assert.match(quote, /invoice\.create/);
    assert.match(quote, /ONE short message/);
  });

  await check("Customer Reply Helper cannot send, delete or post", () => {
    const everyConnectorTool = Array.from(connectorTools.keys());
    assert.ok(everyConnectorTool.includes("gmail.send_message"), "the send tool exists, so the filter is really tested");
    const given = filterConnectorToolKeysForRole("customer_reply_helper", everyConnectorTool);
    assert.deepEqual(
      [...given].sort(),
      ["gmail.create_draft", "gmail.get_message", "gmail.list_threads", "gmail.search_messages", "microsoft.list_messages"]
    );
    const agent = nexusBotRegistry.get("customer_reply_helper");
    const builtIn = sourceOf(NEW_AGENTS.customer_reply_helper.file).allowedToolKeys;
    for (const key of new Set([...given, ...builtIn, ...agent.requiredTools, ...agent.optionalTools])) {
      assert.ok(!/send|delete|trash|post|publish|reply|forward/i.test(key), `${key} is not a sending tool`);
      const tool = connectorTools.get(key);
      if (!tool) continue;
      assert.ok(!["SEND_EXTERNAL", "DELETE_EXTERNAL", "FINANCIAL_WRITE", "ACCOUNT_ADMIN"].includes(tool.actionClass), `${key} is not a risky action`);
    }
    // The only sending tool stays behind the approval queue, and this agent is never handed it.
    assert.equal(toolRequiresApproval(connectorTools.get("gmail.send_message"), {}), true);
    assert.ok(!given.includes("gmail.send_message"));
    assert.deepEqual(filterConnectorToolKeysForRole("customer_reply_helper", ["gmail.send_message", "telegram.send_message", "instagram.send_message"]), []);
    // The other two helpers also get a short fixed list.
    assert.deepEqual(filterConnectorToolKeysForRole("quote_proposal_writer", everyConnectorTool), ["invoice.create"]);
    assert.deepEqual([...filterConnectorToolKeysForRole("get_found_online", everyConnectorTool)].sort(), ["browser.fetch_page", "browser.search"]);
    // Existing roles are filtered exactly as before.
    assert.deepEqual(filterConnectorToolKeysForRole("communication", ["gmail.send_message", "github.list_repos"]), ["gmail.send_message"]);
    assert.deepEqual(filterConnectorToolKeysForRole("finance", ["invoice.create", "gmail.get_message"]), ["invoice.create"]);
    // An odd agent key must fall through to the normal role filter, never to "every tool".
    for (const oddKey of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      assert.deepEqual(filterConnectorToolKeysForRole(oddKey, ["gmail.send_message", "github.list_repos", "browser.search"]), ["browser.search"], oddKey);
    }
  });

  const SAMPLES = {
    get_found_online: [
      "check my website",
      "Why can't people find my shop on Google?",
      "Please audit our website www.tanbakery.example and tell me what to fix",
      "How do I get found online?",
      "my cafe does not show up on Google Maps",
    ],
    customer_reply_helper: [
      "reply to this customer",
      "Help me reply to this customer: Hi, is the cake still available for Saturday?",
      "Draft a reply to the customer complaint about the late delivery",
      "answer this enquiry from a new client",
    ],
    quote_proposal_writer: [
      "write a quote for Mr Tan, 3 aircon servicing at $80 each",
      "Prepare a quotation for painting a 4-room flat, $1,800",
      "make a proposal for Mrs Lim's office cleaning, $450 a month",
      "Quote for ABC Pte Ltd: 10 chairs at $45",
    ],
  };
  /** Requests that must keep going where they went before this change. */
  const UNCHANGED = [
    "summarise my email",
    "Check my unread business emails.",
    "Send this email to customer@example.com.",
    "Write a professional follow-up email for a customer who hasn't responded.",
    "reply to my Instagram comments",
    "reply to the customer's Instagram DM",
    "Do a risk assessment for erecting scaffold",
    "Help me plan a five-day Japan holiday from Singapore.",
    "make an invoice for Mr Tan, $200 for repair",
    "who has not paid me",
    "Create a launch strategy for a new productivity app.",
    "Review our financial performance.",
    "find my flight booking in Google Drive",
    "search Google for the best laksa in Katong",
    "get me a quote for car insurance",
    "give me a motivational quote",
    "check the price on the Shopee website",
    "fix the bug on my website",
    "how many customers replied last week",
    "find my nearest clinic on Google Maps",
    "find my order on the internet",
    "look at my Google Drive and find our website plan",
    "review my website traffic in Google Analytics",
    "answer this: how many customers did we get last month",
    "what's the answer to client churn",
    "answer the customer survey questions for me",
    "remind me to reply to the customer tomorrow",
    "reply to my client and send it now",
    "write a quote post for Instagram",
    "make a post with a quote from a famous founder",
    "create a quote of the week email",
  ];

  await check("plain requests are recognised for the right helper", () => {
    for (const [key, phrases] of Object.entries(SAMPLES)) {
      for (const phrase of phrases) {
        assert.equal(intent.smallBusinessAgentFor(phrase), key, `"${phrase}" -> ${key}`);
        assert.equal(answerHowTo(phrase, "w1"), null, `"${phrase}" is not swallowed by the how-to guides`);
      }
    }
    for (const phrase of UNCHANGED) {
      // Some of these now go to a 0.1.31 helper (Email Writer, Social Post Writer), never to these three.
      assert.ok(!NEW_KEYS.includes(intent.smallBusinessAgentFor(phrase)), `"${phrase}" is left alone by the three helpers`);
    }
    assert.ok(isSafetyRequest("write a proposal for the site safety toolbox talk"));
    assert.equal(intent.smallBusinessAgentFor("write a proposal for the site safety toolbox talk"), undefined, "site safety wins");
  });

  const agentSummary = (agentKey, name, category) => ({ deploymentId: `dep_${agentKey}`, agentKey, name, category, role: name, capabilities: [] });
  const BEFORE = [
    agentSummary("general", "NEXUS General", "BUSINESS"),
    agentSummary("communication", "NEXUS Communication", "BUSINESS"),
    agentSummary("sales", "Sales Specialist", "BUSINESS"),
    agentSummary("marketing", "Marketing Specialist", "BUSINESS"),
    agentSummary("finance", "Finance Specialist", "BUSINESS"),
    agentSummary("operations", "Operations Specialist", "BUSINESS"),
    agentSummary("research", "NEXUS Research", "BUSINESS"),
    agentSummary("travel_planning", "Travel Planning", "PERSONAL"),
    agentSummary("instagram_manager", "Instagram Manager", "PERSONAL"),
    agentSummary("wsh_coordinator", "WSH Coordinator", "BUSINESS"),
  ];
  const AFTER = [...BEFORE, ...NEW_KEYS.map((key) => agentSummary(key, NEW_AGENTS[key].name, "BUSINESS"))];
  const route = (command, eligibleAgents) =>
    routeCommand({ userId: "user_synthetic", workspaceId: "ws_synthetic", contextType: "WORKSPACE", command, eligibleAgents });

  await check("the router sends plain requests to the three helpers", async () => {
    for (const [key, phrases] of Object.entries(SAMPLES)) {
      for (const phrase of phrases) {
        const plan = await route(phrase, AFTER);
        assert.equal(plan.mode, "SINGLE_AGENT", `"${phrase}" runs one agent`);
        assert.deepEqual(plan.selectedAgentDeploymentIds, [`dep_${key}`], `"${phrase}" -> ${key}`);
        assert.equal(plan.canExecuteNow, true);
        assert.deepEqual(plan.requiredConnectors, [], `"${phrase}" starts without a saved login`);
        assert.equal(plan.actionClass, key === "get_found_online" ? "READ_EXTERNAL" : "PREPARATION");
        assert.ok(plan.reason.startsWith(NEW_AGENTS[key].name), "the reason names the helper");
      }
    }
    // A helper that is not deployed is never chosen.
    const without = await route("write a quote for Mr Tan, 3 aircon servicing at $80 each", BEFORE);
    assert.ok(!without.selectedAgentDeploymentIds.some((id) => NEW_KEYS.some((key) => id === `dep_${key}`)));
  });

  await check("existing requests still route exactly as before", async () => {
    for (const phrase of UNCHANGED) {
      const before = await route(phrase, BEFORE);
      const after = await route(phrase, AFTER);
      assert.deepEqual(after.selectedAgentDeploymentIds, before.selectedAgentDeploymentIds, `"${phrase}" picks the same agent`);
      assert.equal(after.mode, before.mode, `"${phrase}" keeps its mode`);
      assert.equal(after.actionClass, before.actionClass, `"${phrase}" keeps its action class`);
      assert.deepEqual(after.requiredConnectors, before.requiredConnectors, `"${phrase}" asks for the same apps`);
      assert.ok(!after.selectedAgentDeploymentIds.some((id) => NEW_KEYS.includes(id.replace("dep_", ""))), `"${phrase}" is not taken by a new helper`);
    }
    const safety = await route("Do a risk assessment for erecting scaffold", AFTER);
    const hasSafety = ["site-safety", "legacy"].includes(process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE);
    assert.deepEqual(safety.selectedAgentDeploymentIds, [hasSafety ? "dep_wsh_coordinator" : "dep_general"]);
  });

  await check("the page reader reports the basics Get Found Online needs", () => {
    const html = `<!doctype html><html lang="en-SG"><head>
      <title>Tan Bakery | Fresh Bread in Tampines</title>
      <meta name="description" content="Fresh bread &amp; cakes baked daily in Tampines.">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta property="og:title" content="Tan Bakery">
      <meta property='og:image' content='https://tanbakery.example/cover.jpg'>
      <link rel="canonical" href="https://tanbakery.example/">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Bakery","name":"Tan Bakery"}</script>
      <script>var h1 = "<h1>not a heading</h1>";</script>
      </head><body>
      <h1>Fresh <em>bread</em> every morning</h1><h2>Our cakes</h2><h2>Find us</h2>
      <img src="a.jpg"><img src="b.jpg" alt="Sourdough loaf">
      <a href="tel:+6561234567">Call</a> <a href="mailto:hello@tanbakery.example?subject=Hi">Email</a>
      <footer><p>Blk 123 Tampines St 11, #01-45. Open 7am to 7pm daily.</p></footer>
      </body></html>`;
    const basics = extractPageBasics(html);
    assert.equal(basics.metaDescription, "Fresh bread & cakes baked daily in Tampines.");
    assert.equal(basics.titleLength, "Tan Bakery | Fresh Bread in Tampines".length);
    assert.deepEqual(basics.h1, ["Fresh bread every morning"]);
    assert.deepEqual(basics.h2, ["Our cakes", "Find us"]);
    assert.equal(basics.language, "en-SG");
    assert.equal(basics.hasMobileViewport, true);
    assert.equal(basics.blocksSearchEngines, false);
    assert.equal(basics.canonical, "https://tanbakery.example/");
    assert.deepEqual(basics.sharePreview, { title: "Tan Bakery", description: null, image: "https://tanbakery.example/cover.jpg" });
    assert.equal(basics.hasBusinessStructuredData, true);
    assert.deepEqual(basics.phoneLinks, ["+6561234567"]);
    assert.deepEqual(basics.emailLinks, ["hello@tanbakery.example"]);
    assert.equal(basics.imagesWithoutAltText, 1);
    assert.match(basics.footerText, /Open 7am to 7pm daily/);

    const bare = extractPageBasics('<html><head><meta name="robots" content="noindex, nofollow"></head><body><p>Hello</p></body></html>');
    assert.equal(bare.metaDescription, null);
    assert.equal(bare.hasMobileViewport, false);
    assert.equal(bare.blocksSearchEngines, true);
    assert.deepEqual(bare.h1, []);
    assert.equal(bare.footerText, null);
    assert.deepEqual(bare.sharePreview, { title: null, description: null, image: null });
    assert.doesNotThrow(() => extractPageBasics(""));
    assert.ok(JSON.stringify(extractPageBasics(`<footer>${"x ".repeat(5000)}</footer>`)).length < 1500, "the extra data stays small");
    for (const value of Object.values(basics).flat()) {
      if (typeof value === "string") assert.ok(!/[<>]/.test(value), "no HTML tags are passed on");
    }
    // A broken or hostile page (opening tags that never close) must not stall the app.
    const started = Date.now();
    for (const piece of ["<script ", "<meta ", "<h1>", "<footer>", "<img ", "<title>", "<script type=application/ld+json>"]) {
      extractPageBasics(piece.repeat(Math.ceil(1_500_000 / piece.length)));
    }
    assert.ok(Date.now() - started < 3000, `unclosed tags are read quickly (${Date.now() - started} ms)`);
  });

  await check("six existing agents kept their key, name and tools, and gained a clear method", () => {
    const EXISTING = [
      { id: "creative", name: "NEXUS Creative", file: "lib/nexus/nexusbot/agents/core.ts", required: [], optional: ["browser.search"], allowed: ["browser.search"] },
      { id: "communication", name: "NEXUS Communication", file: "lib/nexus/nexusbot/agents/core.ts", required: ["get_current_datetime"], optional: ["browser.search"], allowed: ["get_current_datetime", "browser.search"] },
      { id: "sales", name: "Sales Specialist", file: "lib/nexus/nexusbot/agents/core.ts", required: [], optional: ["calculator", "browser.search"], allowed: ["calculator", "browser.search"] },
      { id: "finance", name: "Finance Specialist", file: "lib/nexus/nexusbot/agents/core.ts", required: ["calculator"], optional: ["browser.search"], allowed: ["calculator"] },
      { id: "marketing", name: "Marketing Specialist", file: "lib/nexus/nexusbot/agents/core.ts", required: [], optional: ["calculator", "browser.search"], allowed: ["calculator", "browser.search"] },
      { id: "nb-customer-support", name: "NEXUS Support Resolution Specialist", file: "lib/nexus/nexusbot/agents/operations_legal.ts", required: ["search_local_memory"], optional: ["browser.search"], allowed: ["search_local_memory", "browser.search"] },
    ];
    assert.ok(words(PLAIN_WORK_RULES) < 100, "shared rules stay short");
    for (const rule of [/connected tools/, /NEXUS > Connections/, /Never invent figures, customers, response times, deadlines, prices or results/, /At most one short question/, /one clear next step/]) {
      assert.match(PLAIN_WORK_RULES, rule);
    }
    for (const expected of EXISTING) {
      const agent = nexusBotRegistry.get(expected.id);
      assert.ok(agent, `${expected.id} is still registered`);
      assert.equal(agent.id, expected.id);
      assert.equal(agent.name, expected.name);
      assert.deepEqual(agent.requiredTools, expected.required);
      assert.deepEqual(agent.optionalTools, expected.optional);
      const text = fs.readFileSync(path.join(PROJECT, expected.file), "utf8");
      const start = text.indexOf(`agentName: "${expected.name}"`);
      assert.ok(start > 0);
      const block = text.slice(start, text.indexOf("verificationCriteria", start) > 0 ? text.indexOf("});", start) : undefined);
      const role = block.match(/roleInstructions: `([\s\S]*?)`,\r?\n/);
      assert.ok(role, `${expected.id} has multi-line role instructions`);
      assert.match(role[1], /METHOD\r?\n1\. /, `${expected.id} has a numbered method`);
      assert.ok(role[1].trimEnd().endsWith("${PLAIN_WORK_RULES}"), `${expected.id} ends with the shared rules`);
      const added = words(role[1].replace("${PLAIN_WORK_RULES}", "")) + words(PLAIN_WORK_RULES);
      assert.ok(added <= 190, `${expected.id} instructions stay compact (${added} words)`);
      const allowed = Array.from(block.match(/allowedToolKeys: \[([^\]]*)\]/)[1].matchAll(/"([^"]+)"/g)).map((m) => m[1]);
      assert.deepEqual(allowed, expected.allowed, `${expected.id} built-in tools are unchanged`);
    }
  });

  console.log(`\nagent upgrade: ${passed} checks passed`);
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}
