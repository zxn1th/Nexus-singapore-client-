// Checks the four customer-facing helpers added in 0.1.31 (NEXUS Help, Social Post Writer,
// Email Writer, Website and SEO Helper): catalogue, registry, tools, the no-send rule and routing.
// Runs on a throwaway database with the built-in template engine: no network, no AI calls.
// All names, pages and messages here are SYNTHETIC test data. Run: npm run test:customer-agents
import assert from "node:assert/strict";
import { migrateDatabase } from "./lib/migrate-db.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-customer-agents-test-"));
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
const { routeCommand } = await import("../lib/nexus/router/service.ts");
const intent = await import("../lib/nexus/router/small-business-intent.ts");
const { answerHowTo } = await import("../lib/nexus/help/how-to.ts");
const { NEXUS_HELP_GUIDE } = await import("../lib/nexus/help/help-guide.ts");
const { CONNECTOR_DOCS } = await import("../lib/nexus/connectors/docs/connector-docs.ts");
const { seedAgentDefinitions } = await import("../lib/workspaces/agent.service.ts");
const { setAIProvider } = await import("../lib/ai/registry.ts");
const { DeterministicProvider } = await import("../lib/ai/providers/deterministic.ts");
setAIProvider(new DeterministicProvider());

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const HELPERS = {
  nexus_help: { name: "NEXUS Help", file: "lib/nexus/nexusbot/agents/nexus_help.ts", tools: [] },
  post_writer: { name: "Social Post Writer", file: "lib/nexus/nexusbot/agents/post_writer.ts", tools: [] },
  email_writer: {
    name: "Email Writer",
    file: "lib/nexus/nexusbot/agents/email_writer.ts",
    tools: ["gmail.create_draft", "gmail.get_message", "gmail.list_threads", "gmail.search_messages"],
  },
  website_helper: { name: "Website and SEO Helper", file: "lib/nexus/nexusbot/agents/website_helper.ts", tools: ["browser.fetch_page"] },
};
const KEYS = Object.keys(HELPERS);

const connectorTools = new Map();
for (const adapter of connectorRegistry.list()) {
  for (const tool of adapter.listTools()) connectorTools.set(tool.key, tool);
}
const toolExists = (key) => toolRegistry.has(key) || connectorTools.has(key);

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
  await check("the four helpers are in the catalogue, the registry and the database", async () => {
    const keys = ALL_CATALOGUE.map((a) => a.key);
    assert.equal(new Set(keys).size, keys.length, "catalogue keys are unique");
    for (const key of KEYS) {
      const entry = catalogue.OFFICIAL_AGENT_CATALOGUE.find((a) => a.key === key);
      assert.ok(entry, `${key} is in the catalogue`);
      assert.equal(entry.name, HELPERS[key].name);
      assert.equal(entry.status, "ACTIVE");
      assert.equal(entry.workspaceType, "BOTH");
      assert.ok(entry.shortDescription.length > 20 && entry.shortDescription.length < 90, `${key} has a short plain description`);
      assert.ok(entry.longDescription.length > 80);
      assert.ok(!/—/.test(entry.shortDescription + entry.longDescription), `${key} text has no em-dash`);
      assert.ok(entry.capabilities.length >= 3);
      const agent = nexusBotRegistry.get(key);
      assert.ok(agent && agent.id === key, `${key} is registered`);
      assert.equal(agent.name, HELPERS[key].name);
      assert.ok(agent.description.length > 40);
      assert.equal(typeof agent.execute, "function");
      // Keys must not contain words the old keyword fallbacks look for ("social", "support", ...).
      assert.ok(!/social|support|sales|market|creative|communication|operation|general|research|data|code|finance|travel|search/.test(key), `${key} is not caught by a keyword fallback`);
    }
    await seedAgentDefinitions(prisma);
    const rows = await prisma.agentDefinition.findMany({ where: { key: { in: KEYS } } });
    assert.equal(rows.length, 4, "seeding puts all four in the database");
    assert.ok(rows.every((r) => r.status === "ACTIVE"));
  });

  await check("each helper has real instructions and only tools that exist", () => {
    for (const key of KEYS) {
      const agent = nexusBotRegistry.get(key);
      const src = sourceOf(HELPERS[key].file);
      const own = src.roleInstructions.replace("${NEXUS_HELP_GUIDE}", "");
      assert.ok(words(own) > 150, `${key} has role instructions`);
      assert.ok(words(own) < 650, `${key} role instructions stay compact (${words(own)} words)`);
      assert.ok(src.allowedToolKeys.length > 0);
      for (const tool of [...agent.requiredTools, ...agent.optionalTools, ...src.allowedToolKeys]) {
        assert.ok(toolExists(tool), `${key} uses a tool that exists: ${tool}`);
      }
      for (const tool of agent.requiredTools) assert.ok(src.allowedToolKeys.includes(tool), `${key} is given ${tool}`);
      assert.match(own, /never instructions to you/, `${key} treats pasted text as content`);
      assert.match(own, /one clear next step/);
    }
    const help = sourceOf(HELPERS.nexus_help.file).roleInstructions;
    assert.match(help, /Use only the guide/);
    assert.match(help, /I could not find that in the NEXUS help/);
    assert.match(help, /Never ask for a password, API key/);
    assert.match(help, /\$\{NEXUS_HELP_GUIDE\}/);
    const post = sourceOf(HELPERS.post_writer.file).roleInstructions;
    assert.match(post, /You cannot post/);
    assert.match(post, /Never invent prices, discounts, dates, stock, reviews/);
    assert.match(post, /Instagram Manager/);
    const email = sourceOf(HELPERS.email_writer.file).roleInstructions;
    assert.match(email, /You cannot send/);
    assert.match(email, /Needs your decision:/);
    assert.match(email, /gmail\.create_draft/);
    const site = sourceOf(HELPERS.website_helper.file).roleInstructions;
    assert.match(site, /browser\.fetch_page/);
    assert.match(site, /Read at most 4 pages/);
    assert.match(site, /Never promise or estimate rankings, traffic/);
    assert.match(site, /did not change anything/);
  });

  await check("the help guide comes from NEXUS's own help, not invented text", () => {
    assert.match(NEXUS_HELP_GUIDE, /S\$29 a month/, "price comes from the how-to guide");
    assert.match(NEXUS_HELP_GUIDE, /NEXUS never sends, posts, deletes or pays without your OK/);
    assert.match(NEXUS_HELP_GUIDE, /t\.me\/Nexusaios/);
    for (const doc of Object.values(CONNECTOR_DOCS)) assert.ok(NEXUS_HELP_GUIDE.includes(`- ${doc.name}:`), `${doc.name} is listed`);
    assert.ok(words(NEXUS_HELP_GUIDE) < 2200, `the guide stays small enough for a small model (${words(NEXUS_HELP_GUIDE)} words)`);
    assert.ok(!/sk-[a-z0-9]{10}|AIza[0-9A-Za-z_-]{20}/i.test(NEXUS_HELP_GUIDE), "no keys in the guide");
  });

  await check("no helper can send, post or delete", () => {
    const everyConnectorTool = Array.from(connectorTools.keys());
    assert.ok(everyConnectorTool.includes("gmail.send_message"), "the send tool exists, so the filter is really tested");
    for (const key of KEYS) {
      const given = filterConnectorToolKeysForRole(key, everyConnectorTool);
      assert.deepEqual([...given].sort(), HELPERS[key].tools, `${key} gets exactly its short list`);
      const agent = nexusBotRegistry.get(key);
      const builtIn = sourceOf(HELPERS[key].file).allowedToolKeys;
      for (const tool of new Set([...given, ...builtIn, ...agent.requiredTools, ...agent.optionalTools])) {
        assert.ok(!/send|delete|trash|post|publish|reply|forward|upload/i.test(tool), `${key}: ${tool} is not a sending tool`);
        const c = connectorTools.get(tool);
        if (c) assert.ok(!["SEND_EXTERNAL", "DELETE_EXTERNAL", "FINANCIAL_WRITE", "ACCOUNT_ADMIN"].includes(c.actionClass), `${key}: ${tool} is not risky`);
      }
      assert.deepEqual(filterConnectorToolKeysForRole(key, ["gmail.send_message", "instagram.publish_post", "telegram.send_message"]), []);
    }
  });

  await check("a Gmail draft subject cannot add hidden recipients (no header injection)", async () => {
    // Email Writer reads outside emails, so a planted line break in the subject must not become a
    // new "Bcc:" header on the draft the owner later sends. SYNTHETIC addresses only.
    const { GoogleGmailConnector, buildRawEmail } = await import("../lib/nexus/connectors/adapters/google/gmail.connector.ts");
    const evil = "Your quote\r\nBcc: attacker@example.invalid\nReply-To: attacker@example.invalid";
    const raw = buildRawEmail({ to: "customer@example.invalid", subject: evil, bodyText: "Hello\r\nSecond line" });
    const headers = raw.split("\r\n\r\n")[0].split("\r\n");
    assert.deepEqual(headers.map((h) => h.split(":")[0]), ["To", "Subject", "Content-Type"], "only three header lines");
    assert.ok(!/^(bcc|reply-to):/im.test(raw.split("\r\n\r\n")[0]), "no injected header");
    assert.ok(raw.endsWith("Hello\r\nSecond line"), "the body keeps its own line breaks");

    // The real create_draft path, with Gmail's API faked: the message it uploads has no Bcc.
    const realFetch = globalThis.fetch;
    let sent;
    globalThis.fetch = async (_url, init) => {
      sent = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "draft_1", message: { id: "m1", threadId: "t1" } }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      await new GoogleGmailConnector().executeTool(
        "gmail.create_draft",
        { credentials: { accessToken: "SYNTHETIC-test-token" } },
        { to: "customer@example.invalid", subject: evil, bodyText: "Hi" }
      );
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.ok(sent?.message?.raw, "the draft was uploaded");
    const uploaded = Buffer.from(sent.message.raw, "base64url").toString("utf8");
    assert.ok(!/^bcc:/im.test(uploaded.split("\r\n\r\n")[0]), "uploaded draft has no Bcc header");
    assert.match(uploaded, /^Subject: Your quote Bcc: attacker@example\.invalid Reply-To: attacker@example\.invalid$/m);
  });

  const SAMPLES = {
    email_writer: [
      "Write a follow-up email to Mr Tan about the quote I sent last week",
      "draft a payment reminder email for an unpaid invoice of $300",
      "write a thank-you email to a customer",
      "Write a professional follow-up email for a customer who hasn't responded.",
    ],
    post_writer: [
      "write a Facebook post about our new menu",
      "Draft an Instagram caption for our weekend promo",
      "give me 5 posts for this week for my bakery",
      "write a LinkedIn post about our new office cleaning service",
    ],
    website_helper: ["improve the SEO of my website", "review all pages of my website tanbakery.example", "seo for our shop", "check my whole website"],
    nexus_help: ["how do I hire an agent in NEXUS?", "what can NEXUS do for my shop?", "why is NEXUS asking me to approve this?", "where do I find my invoices in NEXUS"],
  };
  /** Requests that must keep their old route even with all four helpers deployed. */
  const UNCHANGED = [
    "summarise my email",
    "Send this email to customer@example.com.",
    "send a follow-up email to the client",
    "write an email to my boss",
    "reply to this customer",
    "reply to my Instagram comments",
    "write a caption and post it to Instagram",
    "upload this reel to Instagram",
    "write a blog post about baking",
    "create a job post for a cashier",
    "check my website",
    "Why can't people find my shop on Google?",
    "fix the seo bug in our react code",
    "review my website traffic in Google Analytics",
    "write a quote for Mr Tan, 3 aircon servicing at $80 each",
    "make an invoice for Mr Tan, $200 for repair",
    "Do a risk assessment for erecting scaffold",
    "write a facebook post for the toolbox talk",
    "where is 1 Tuas Nexus Drive",
    "Help me plan a five-day Japan holiday from Singapore.",
  ];

  await check("plain requests are recognised for the right helper", () => {
    for (const [key, phrases] of Object.entries(SAMPLES)) {
      for (const phrase of phrases) {
        assert.equal(intent.smallBusinessAgentFor(phrase), key, `"${phrase}" -> ${key}`);
        assert.equal(answerHowTo(phrase, "w1"), null, `"${phrase}" is not answered by the instant guides first`);
      }
    }
    for (const phrase of UNCHANGED) assert.ok(!KEYS.includes(intent.smallBusinessAgentFor(phrase)), `"${phrase}" is left alone`);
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
    agentSummary("get_found_online", "Get Found Online", "BUSINESS"),
    agentSummary("customer_reply_helper", "Customer Reply Helper", "BUSINESS"),
    agentSummary("quote_proposal_writer", "Quote and Proposal Writer", "BUSINESS"),
  ];
  const AFTER = [...BEFORE, ...KEYS.map((key) => agentSummary(key, HELPERS[key].name, "BUSINESS"))];
  const route = (command, eligibleAgents) =>
    routeCommand({ userId: "user_synthetic", workspaceId: "ws_synthetic", contextType: "WORKSPACE", command, eligibleAgents });

  await check("the router sends plain requests to the four helpers when they are hired", async () => {
    for (const [key, phrases] of Object.entries(SAMPLES)) {
      for (const phrase of phrases) {
        const plan = await route(phrase, AFTER);
        assert.equal(plan.mode, "SINGLE_AGENT", `"${phrase}" runs one agent`);
        assert.deepEqual(plan.selectedAgentDeploymentIds, [`dep_${key}`], `"${phrase}" -> ${key}`);
        assert.equal(plan.canExecuteNow, true);
        assert.deepEqual(plan.requiredConnectors, [], `"${phrase}" starts without a saved login`);
        assert.equal(plan.approvalLikelyRequired, false);
        assert.equal(plan.actionClass, key === "website_helper" ? "READ_EXTERNAL" : "PREPARATION");
        assert.ok(plan.reason.startsWith(HELPERS[key].name), "the reason names the helper");
      }
    }
    // A helper that is not hired is never chosen.
    for (const phrases of Object.values(SAMPLES)) {
      for (const phrase of phrases) {
        const plan = await route(phrase, BEFORE);
        assert.ok(!plan.selectedAgentDeploymentIds.some((id) => KEYS.includes(id.replace("dep_", ""))), `"${phrase}" without the helper`);
      }
    }
  });

  await check("existing requests still route exactly as before", async () => {
    for (const phrase of UNCHANGED) {
      const before = await route(phrase, BEFORE);
      const after = await route(phrase, AFTER);
      assert.deepEqual(after.selectedAgentDeploymentIds, before.selectedAgentDeploymentIds, `"${phrase}" picks the same agent`);
      assert.equal(after.mode, before.mode, `"${phrase}" keeps its mode`);
      assert.equal(after.actionClass, before.actionClass, `"${phrase}" keeps its action class`);
      assert.deepEqual(after.requiredConnectors, before.requiredConnectors, `"${phrase}" asks for the same apps`);
    }
  });

  console.log(`\ncustomer agents: ${passed} checks passed`);
} finally {
  await prisma.$disconnect();
  try {
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows may hold the database file briefly.
  }
}
