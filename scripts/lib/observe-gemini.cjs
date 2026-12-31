// Passive, local test diagnostics. Never log headers, arguments, bodies or URL queries.
const { subscribe } = require("node:diagnostics_channel");
const timings = new WeakMap();
subscribe("undici:request:create", ({ request }) => {
  if (request.origin === "https://generativelanguage.googleapis.com") timings.set(request, Date.now());
});
for (const event of ["headers", "error"]) {
  subscribe("undici:request:" + event, ({ request, response }) => {
    if (!process.connected || !timings.has(request)) return;
    const path = request.path.split("?")[0];
    const model = path.match(/^\/v1(?:beta)?\/models\/(gemini-[a-z0-9.-]+):generateContent$/)?.[1];
    process.send({
      model: model || (path.endsWith("/models") ? "discovery" : "other"),
      status: response?.statusCode ?? "no response",
      elapsedMs: Date.now() - timings.get(request),
    });
    timings.delete(request);
  });
}
