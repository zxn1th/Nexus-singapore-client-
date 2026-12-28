// Load before the app. Provider settings are read at import time.
import { TEST_DB_URL } from "./test-db.mjs";
import path from "node:path";

export const tempDirectory = path.dirname(TEST_DB_URL.slice(5));
process.env.NEXUS_AI_SETTINGS_PATH = path.join(tempDirectory, "settings.json");
process.env.AI_PROVIDER = "openai";
process.env.OPENAI_API_KEY = "hub-panel-fixture";
for (const key of ["AI_API_KEY", "AI_BASE_URL", "NVIDIA_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY"]) {
  delete process.env[key];
}

export const complaintsCommand = "Analyse this regional customer complaints dataset and prepare a management presentation.";
export const tokenCommand = "Reply with exactly: NEXUSBOT_PANEL_OK";
export const travelCommand = "Plan a 6-day trip to Vienna and Hallstatt for me";
const routes = new Map([
  [complaintsCommand, "operations"],
  [tokenCommand, null],
  [travelCommand, "travel_planning"],
]);

// Only the HTTP boundary is simulated. Keep the router, adapters, connector
// parsers and event stream in the test, and record even requests they swallow.
export const fixtureCalls = [];
function reply(call, content) {
  fixtureCalls.push(call);
  return Response.json({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] });
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const params = url.searchParams;
  if (url.href === "https://api.openai.com/v1/chat/completions" && init?.method === "POST") {
    const { messages, response_format } = JSON.parse(init.body);
    const prompt = messages.at(-1)?.content;
    if (response_format?.type === "json_object" && routes.has(prompt)) {
      const agent = routes.get(prompt);
      return reply(`route:${agent ?? "direct"}`, JSON.stringify({
        intent: agent ?? "direct_reply",
        mode: agent ? "SINGLE_AGENT" : "DIRECT_REPLY",
        actionClass: agent ? "PREPARATION" : "KNOWLEDGE_REASONING",
        selectedAgentDeploymentIds: agent ? [agent] : [],
        reason: agent ? `Request requires ${agent}.` : "No agent needed.",
      }));
    }
    if (prompt === tokenCommand) return reply("direct", "NEXUSBOT_PANEL_OK");
    if (messages[0]?.content.includes("Data & Operations Specialist")) {
      return reply("narrative", "Review billing and shipping complaints by region. Compare resolution times with escalations before prioritizing changes to the support process.");
    }
  }
  if (url.origin === "https://api.frankfurter.dev" && url.pathname === "/v1/latest"
      && params.get("from") === "EUR" && params.get("to") === "SGD") {
    const amount = Number(params.get("amount"));
    fixtureCalls.push(`fx:${amount}`);
    return Response.json({ base: "EUR", date: "2026-01-07", rates: { SGD: amount * 1.5 } });
  }
  if (url.origin === "https://api.duckduckgo.com" && params.get("q")?.includes("Vienna to Hallstatt")) {
    fixtureCalls.push("search");
    return Response.json({
      Heading: "Vienna to Hallstatt", AbstractText: "Train and ferry options.", AbstractURL: "https://travel.test/route",
      RelatedTopics: [
        { Text: "Train timetable", FirstURL: "https://travel.test/rail" },
        { Text: "Ferry timetable", FirstURL: "https://travel.test/ferry" },
      ],
    });
  }
  fixtureCalls.push(`unexpected:${url.origin}${url.pathname}`);
  return Response.json({ error: "Request outside the hub fixtures" }, { status: 404 });
};
