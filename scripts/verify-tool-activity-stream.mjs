/**
 * Verifies that a specialist's real tool calls reach the Tools & Gateways panel:
 * executor timing → lifecycle events → store reducers → connector chips.
 * Uses only free/no-auth tools; no paid connector is called.
 */
import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { toolExecutor } from "../lib/ai/tools/executor.ts";
import { prisma } from "../lib/prisma.ts";
import { createToolActivityHooks, describeToolOutput } from "../lib/nexus/orchestration/tool-activity.ts";
import { connectorForTool, resolveToolKey } from "../lib/nexus/connectors/tool-connector-map.ts";
import {
  applyToolInvoking,
  applyToolResult,
  buildConnectorChips,
  hasSucceededToolCall,
  mergeAvailableConnectors,
  safeHttpUrl,
  settleOpenToolRoutes,
  toolRouteStatus,
} from "../lib/nexus/tool-routes.ts";

let passed = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  ✓ ${name}`);
    });
}

async function main() {
  console.log("\nNEXUS — TOOL ACTIVITY STREAM VERIFICATION\n");

  await check("tool keys resolve from sanitized model names to registered keys", () => {
    const allowed = ["weather.current", "flights.search_prices", "calculator"];
    assert.equal(resolveToolKey("weather_current", allowed), "weather.current");
    assert.equal(resolveToolKey("flights_search_prices", allowed), "flights.search_prices");
    assert.equal(resolveToolKey("calculator", allowed), "calculator");
    assert.equal(resolveToolKey("unknown_tool", allowed), "unknown_tool");
  });

  await check("connector lookup maps connector tools to their adapter and the rest to built-ins", () => {
    assert.equal(connectorForTool("weather.current").name, "Global Weather Intelligence");
    assert.equal(connectorForTool("wikipedia.summary").name, "Wikipedia Open Knowledge");
    assert.equal(connectorForTool("calculator").key, "nexus_builtin");
  });

  await check("hooks emit resolved connectors and invoking → executed / failed with timing", () => {
    const events = [];
    const hooks = createToolActivityHooks({
      emit: (type, extra) => events.push({ type, ...extra }),
      commandId: "cmd_1",
      agentDeploymentId: "dep_1",
      agentKey: "travel_planning",
      agentName: "Travel Planning Specialist",
    });

    hooks.onToolsResolved(["weather.current", "weather.forecast", "wikipedia.summary", "calculator"]);
    const resolved = events.find((e) => e.type === "agent.tools.resolved");
    assert.ok(resolved, "agent.tools.resolved emitted");
    const names = resolved.payload.connectors.map((c) => c.name);
    assert.deepEqual(names, ["Global Weather Intelligence", "Wikipedia Open Knowledge", "NEXUS built-in tools"]);
    assert.equal(resolved.payload.connectors[0].toolCount, 2);

    hooks.onToolEvent({ type: "tool.requested", toolKey: "weather_current", toolCallId: "c1", data: { city: "London" } });
    hooks.onToolEvent({ type: "tool.completed", toolKey: "weather_current", toolCallId: "c1", data: { days: [1, 2, 3] }, durationMs: 412 });
    hooks.onToolEvent({ type: "tool.requested", toolKey: "wikipedia_summary", toolCallId: "c2", data: {} });
    hooks.onToolEvent({ type: "tool.failed", toolKey: "wikipedia_summary", toolCallId: "c2", data: { code: "TIMEOUT", message: "Upstream timed out" }, durationMs: 9000 });

    const invoking = events.find((e) => e.type === "tool.invoking");
    assert.equal(invoking.toolKey, "weather.current");
    assert.equal(invoking.connectorName, "Global Weather Intelligence");
    assert.equal(invoking.agentName, "Travel Planning Specialist");
    assert.equal(invoking.payload.toolCallId, "c1");
    assert.ok(invoking.actionRoute.includes("Travel Planning Specialist"));

    const executed = events.find((e) => e.type === "tool.executed");
    assert.equal(executed.durationMs, 412);
    assert.equal(executed.message, "days: 3 items");
    assert.equal(executed.payload.success, true);
    assert.deepEqual(executed.payload.output, { days: [1, 2, 3] });

    const failed = events.find((e) => e.type === "tool.failed");
    assert.equal(failed.toolKey, "wikipedia.summary");
    assert.equal(failed.message, "Upstream timed out");
    assert.equal(failed.payload.success, false);
  });

  await check("oversized tool output is not streamed", () => {
    const events = [];
    const hooks = createToolActivityHooks({
      emit: (type, extra) => events.push({ type, ...extra }),
      commandId: "cmd_2",
      agentDeploymentId: "dep_2",
      agentKey: "research",
      agentName: "Research",
    });
    hooks.onToolEvent({ type: "tool.completed", toolKey: "browser.fetch_page", toolCallId: "big", data: { content: "x".repeat(60_000) }, durationMs: 5 });
    assert.equal(events[0].payload.output, undefined);
    assert.equal(describeToolOutput("short text"), "short text");
  });

  await check("reducers settle the matching call by toolCallId and keep failures as failed", () => {
    let routes = [];
    routes = applyToolInvoking(routes, { toolKey: "weather.current", connectorName: "Weather", payload: { toolCallId: "a" } });
    routes = applyToolInvoking(routes, { toolKey: "weather.current", connectorName: "Weather", payload: { toolCallId: "b" } });
    assert.equal(routes.length, 2);
    assert.ok(routes.every((r) => toolRouteStatus(r) === "running"));

    routes = applyToolResult(routes, { toolKey: "weather.current", durationMs: 50, payload: { toolCallId: "b", output: { ok: 1 } } }, "succeeded");
    assert.equal(toolRouteStatus(routes[0]), "running", "first call untouched");
    assert.equal(toolRouteStatus(routes[1]), "succeeded");
    assert.equal(routes[1].durationMs, 50);
    assert.deepEqual(routes[1].data, { ok: 1 });

    routes = applyToolResult(routes, { toolKey: "weather.current", durationMs: 70, message: "boom", payload: { toolCallId: "a" } }, "failed");
    assert.equal(toolRouteStatus(routes[0]), "failed");
    assert.equal(routes[0].message, "boom");

    // Legacy routes (no status) count as succeeded once timed
    assert.equal(toolRouteStatus({ toolKey: "x", connectorName: "y", actionRoute: "z", durationMs: 3 }), "succeeded");
    assert.equal(toolRouteStatus({ toolKey: "x", connectorName: "y", actionRoute: "z" }), "running");
  });

  await check("connector chips list available connectors with used and failed ones first", () => {
    const available = mergeAvailableConnectors(
      [{ key: "public_weather", name: "Weather", isPublic: true, toolCount: 2 }],
      [
        { key: "public_wikipedia", name: "Wikipedia", isPublic: true, toolCount: 2 },
        { key: "nexus_builtin", name: "NEXUS built-in tools", isPublic: true, toolCount: 3 },
        { key: "public_weather", name: "Weather", isPublic: true, toolCount: 2 },
      ]
    );
    assert.equal(available.length, 3);

    const routes = [
      { toolKey: "wikipedia.summary", connectorName: "Wikipedia", actionRoute: "", status: "succeeded", durationMs: 10 },
      { toolKey: "wikipedia.search", connectorName: "Wikipedia", actionRoute: "", status: "failed", durationMs: 10 },
    ];
    const chips = buildConnectorChips(available, routes);
    assert.deepEqual(chips.map((c) => c.name), ["Wikipedia", "Weather", "NEXUS built-in tools"]);
    assert.equal(chips[0].state, "failed");
    assert.equal(chips[0].calls, 2);
    assert.equal(chips[1].state, "idle");
    assert.equal(buildConnectorChips(undefined, undefined).length, 0);
  });

  await check("team sub-agents sharing one set of hooks keep every tool key resolvable", () => {
    const events = [];
    const hooks = createToolActivityHooks({
      emit: (type, extra) => events.push({ type, ...extra }),
      commandId: "cmd_team",
      agentDeploymentId: "dep_team",
      agentKey: "research_team",
      agentName: "Research Team",
    });
    hooks.onToolsResolved(["weather.current"]);
    hooks.onToolsResolved(["wikipedia.summary"]);
    hooks.onToolEvent({ type: "tool.requested", toolKey: "weather_current", toolCallId: "t1", data: {} });
    const invoking = events.find((e) => e.type === "tool.invoking");
    assert.equal(invoking.toolKey, "weather.current");
    assert.equal(invoking.connectorName, "Global Weather Intelligence");
    assert.equal(invoking.payload.input, undefined, "tool arguments are not streamed");
  });

  await check("duplicate call ids settle the still-running call, and open calls fail when the run ends", () => {
    let routes = applyToolInvoking([], { toolKey: "a", connectorName: "A", payload: { toolCallId: "tc_text_1" } });
    routes = applyToolResult(routes, { toolKey: "a", durationMs: 1, payload: { toolCallId: "tc_text_1" } }, "succeeded");
    routes = applyToolInvoking(routes, { toolKey: "b", connectorName: "B", payload: { toolCallId: "tc_text_1" } });
    routes = applyToolResult(routes, { toolKey: "b", durationMs: 2, payload: { toolCallId: "tc_text_1" } }, "failed");
    assert.equal(toolRouteStatus(routes[0]), "succeeded", "earlier settled call untouched");
    assert.equal(toolRouteStatus(routes[1]), "failed");

    routes = applyToolInvoking(routes, { toolKey: "c", connectorName: "C", payload: { toolCallId: "c1" } });
    const settled = settleOpenToolRoutes(routes);
    assert.equal(toolRouteStatus(settled[2]), "failed");
    assert.equal(settled[2].message, "No result received before the run ended");
    assert.equal(settleOpenToolRoutes(settled), settled, "no-op when nothing is running");

    assert.equal(hasSucceededToolCall([{ toolKey: "x", connectorName: "y", actionRoute: "", status: "failed" }]), false);
    assert.equal(hasSucceededToolCall(settled), true);
  });

  await check("only absolute http(s) URLs from tool output are accepted", () => {
    assert.equal(safeHttpUrl("https://en.wikipedia.org/wiki/London")?.hostname, "en.wikipedia.org");
    assert.equal(safeHttpUrl("javascript:alert(1)"), null);
    assert.equal(safeHttpUrl("//duckduckgo.com/l/?u=x"), null);
    assert.equal(safeHttpUrl(undefined), null);
  });

  await check("executor tool loop reports real durations for completed and failed calls", async () => {
    // The throwaway test database starts empty: make a SYNTHETIC owner and workspace for this check.
    const owner = await prisma.user.create({ data: { firebaseUid: `fb_tool_${Date.now()}`, email: `tool.${Date.now()}@nexus.test` } });
    const ws = await prisma.workspace.create({ data: { name: "Tool test", slug: `tool-test-${Date.now()}`, type: "BUSINESS", ownerId: owner.id } });
    assert.ok(ws, "needs a workspace in the test DB");
    let round = 0;
    const adapter = {
      async generate() {
        round++;
        if (round === 1) {
          return {
            text: "",
            toolCalls: [
              { id: "calc_1", name: "calculator", arguments: { expression: "2 + 2" } },
              { id: "denied_1", name: "terminal_run", arguments: { command: "echo hi" } },
            ],
            finishReason: "tool_calls",
          };
        }
        return { text: "Final answer: 4", finishReason: "stop" };
      },
    };
    const events = [];
    const res = await toolExecutor.runToolLoop({
      adapter,
      config: {},
      messages: [{ role: "user", content: "what is 2+2" }],
      options: { model: "fake" },
      context: { userId: "anonymous", workspaceId: ws.id },
      allowedToolKeys: ["calculator"],
      onEvent: (e) => events.push(e),
    });
    assert.ok(res.finalText.includes("4"));
    const completed = events.find((e) => e.toolCallId === "calc_1" && e.type === "tool.completed");
    assert.ok(completed, "calculator completed");
    assert.equal(typeof completed.durationMs, "number");
    const denied = events.find((e) => e.toolCallId === "denied_1" && e.type !== "tool.requested");
    assert.equal(denied.type, "tool.failed", "tool outside the allow-list fails");
    assert.equal(typeof denied.durationMs, "number");
  });

  console.log(`\n${passed} checks passed\n`);
}

main()
  .catch((err) => {
    console.error("\nFAILED:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
