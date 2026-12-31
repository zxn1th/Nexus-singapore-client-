// Loaded only by the disposable browser test. Keep all Gemini traffic in process.
const { setTimeout: delay } = require("node:timers/promises");
const original = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = new URL(url.url ?? url);
  if (target.hostname !== "generativelanguage.googleapis.com") return original(url, init);
  const key = new Headers(init.headers).get("x-goog-api-key");
  if (!key?.startsWith("AQ.fixture") && !key?.startsWith("AIzaFixture")) return new Response(null, { status: 401 });
  const model = "models/gemini-3.1-flash-lite";
  if (target.pathname.endsWith("/models")) return Response.json({
    models: [{ name: model, supportedGenerationMethods: ["generateContent"] }],
  });
  if (!target.pathname.endsWith(model + ":generateContent") || key.includes("reject")) return new Response(null, { status: 404 });
  const payload = JSON.parse(init.body);
  const parts = payload.contents.flatMap(item => item.parts);
  const prompt = parts.map(part => part.text).join(" ");
  const reply = (...items) => Response.json({ candidates: [{ content: { role: "model", parts: items }, finishReason: "STOP" }] });
  if (prompt.includes("Check the agreed next step")) {
    return reply({ text: prompt.includes("Review the budget on Tuesday") ? "Could we review your budget on Tuesday?" : "No matching history" });
  }
  if (prompt.includes("only the word READY")) return reply({ text: "READY" });
  if (init.body.includes("ELIGIBLE_AGENTS")) {
    return reply({ text: JSON.stringify({
      intent: "stock check", mode: "SINGLE_AGENT", actionClass: "KNOWLEDGE_REASONING",
      selectedAgentDeploymentIds: ["finance"], reason: "Check totals with Finance",
    }) });
  }
  if (prompt.includes("WAIT_FOR_STOP")) {
    await delay(25000, null, { signal: init.signal });
    return reply({ text: "Unexpected completion" });
  }
  const status = prompt.match(/status fixture (NEEDS_INFORMATION|REQUIRES_CONNECTOR|PREPARED_ACTION|CAPABILITY_MISMATCH)/)?.[1];
  if (status && prompt.includes("status fixture")) {
    return reply({ text: JSON.stringify({ status, summary: "Awaiting worker input", content: "Check the next action." }) });
  }
  if (!parts.some(p => p.functionResponse)) {
    return reply({ functionCall: { name: "calculator", id: "total", args: { expression: "9*8" } }, thoughtSignature: "fixture-signed-turn" });
  }
  const calc = parts.find(p => p.functionResponse?.id === "total");
  if (!parts.some(p => p.thoughtSignature === "fixture-signed-turn") || !JSON.stringify(calc || {}).includes("72")) {
    return new Response(null, { status: 400 });
  }
  return reply({ text: "Stock total is 72 units." });
};
