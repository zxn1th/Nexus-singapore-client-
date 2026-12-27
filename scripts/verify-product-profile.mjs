import assert from "node:assert/strict";
import { productProfile, featureAvailable, packAvailable, agentAvailable, connectorAvailable, isCoreEssentialAgent, blockedProductRoute } from "../lib/nexus/product-profile.ts";
import { CO_NEURAL_CORES } from "../lib/nexus/seed.ts";
assert.equal(productProfile("bad-input"), "core");
assert.equal(productProfile("core"), "core");
for (const f of ["packs", "real-estate", "safety", "product-finder"]) {
  assert.equal(featureAvailable(f, "core"), false);
  assert.equal(featureAvailable(f, "legacy"), true);
  assert.equal(blockedProductRoute("/app/w/demo/" + f, "core"), true);
  assert.equal(blockedProductRoute("/api/workspaces/demo/" + f + "/test", "core"), true);
  assert.equal(blockedProductRoute("/app/w/demo/" + f, "legacy"), false);
}
for (const f of ["chat", "workforce", "second-brain", "connections", "approvals", "settings", "systems", "today"]) assert.equal(blockedProductRoute("/app/w/demo/" + f, "core"), false);
assert.equal(blockedProductRoute("/api/product-finder/access", "core"), true);
assert.equal(featureAvailable("real-estate", "property"), true);
assert.equal(featureAvailable("safety", "site-safety"), true);
assert.equal(featureAvailable("product-finder", "commerce"), true);
assert.equal(packAvailable("car_dealer", "car-dealer"), true);
assert.equal(packAvailable("property_agent", "car-dealer"), false);
assert.equal(packAvailable("car_dealer", "core"), false);
assert.equal(packAvailable("car_dealer", "legacy"), true);
assert.equal(agentAvailable("wsh_coordinator", "core"), false);
assert.equal(agentAvailable("property_agent_assistant", "core"), false);
assert.equal(agentAvailable("wsh_coordinator", "site-safety"), true);
assert.equal(agentAvailable("property_agent_assistant", "property"), true);
assert.equal(agentAvailable("general", "core"), true);
for (const key of ["autodesk", "sharepoint_project", "procore", "site_safety"]) {
  assert.equal(connectorAvailable(key, "core"), false);
  assert.equal(connectorAvailable(key, "site-safety"), true);
  assert.equal(connectorAvailable(key, "legacy"), true);
}
assert.equal(connectorAvailable("google_drive", "core"), true);
assert.equal(connectorAvailable("tiktok", "core"), false);
assert.equal(connectorAvailable("tiktok", "commerce"), true);
assert.equal(connectorAvailable("real_estate_automator", "core"), false);
assert.equal(connectorAvailable("real_estate_automator", "property"), true);
assert.equal(isCoreEssentialAgent("general"), true);
assert.equal(isCoreEssentialAgent("wsh_coordinator"), false);
assert.deepEqual(CO_NEURAL_CORES.map(x=>x.page).sort(), ["today","chat","workforce","approvals","connections","second-brain"].sort());
console.log("PASS: profile defaults, feature gates, direct route isolation, per-pack scope, and core home circles.");