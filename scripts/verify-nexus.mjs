import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require = createRequire(import.meta.url);
const cache = new Map();
let now = 0, sequence = 0;
const timers = new Map();
const schedule = (callback, delay) => { const id = ++sequence; timers.set(id, { callback, at: now + delay }); return id; };
function advance(ms) { const end = now + ms; while(true){ const next = [...timers.entries()].filter(([,t]) => t.at <= end).sort((a,b)=>a[1].at-b[1].at)[0]; if(!next) break; now = next[1].at; timers.delete(next[0]); next[1].callback(); } now = end; }
function sourceModule(file) {
  const absolute = path.resolve(file); if(cache.has(absolute)) return cache.get(absolute).exports;
  const loadedModule = { exports: {} }; cache.set(absolute, loadedModule);
  const compiled = ts.transpileModule(readFileSync(absolute,"utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  // "@/..." is the project root alias from tsconfig.json; "./x" and "@/x" load the TypeScript source.
  const local = (base) => [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((f) => existsSync(f)) || `${base}.ts`;
  const scopedRequire = (specifier) => specifier.startsWith(".") ? sourceModule(local(path.resolve(path.dirname(absolute), specifier))) : specifier.startsWith("@/") ? sourceModule(local(path.resolve(specifier.slice(2)))) : require(specifier);
  const execute = vm.runInThisContext(`(function(require,module,exports,setTimeout,clearTimeout){${compiled}\n})`, { filename: absolute });
  execute(scopedRequire, loadedModule, loadedModule.exports, schedule, id=>timers.delete(id)); return loadedModule.exports;
}
const { useNexus } = sourceModule("lib/nexus/store.ts");
const { workforceService } = sourceModule("lib/nexus/service.ts");
const { initialApproval, buildGraph } = sourceModule("lib/nexus/seed.ts");
const { money } = sourceModule("lib/nexus/format.ts");
const disconnect = workforceService.subscribe(event=>useNexus.getState().receiveEvent(event));
function reset(workspaceId="business", disabledAgents=[]) { workforceService.cancel(); useNexus.setState({ workspaceId, disabledAgents, approval:{...initialApproval}, execution:null, selectedId:null, panel:null, events:[], notice:null, welcomeOpen:false }); }

reset(); useNexus.getState().runCommand("Show me what needs my attention today and prepare anything that requires my approval.");
assert.equal(useNexus.getState().execution.phase,"routing"); advance(6300); assert.equal(useNexus.getState().execution.phase,"returning");
advance(2200); assert.equal(useNexus.getState().execution.phase,"review"); assert.equal(useNexus.getState().panel,"approvals");
advance(100000); assert.equal(useNexus.getState().execution.phase,"review", "Approval must wait indefinitely for a human decision");
useNexus.getState().updateApproval(2600,"Updated invoice MS-1026A"); useNexus.getState().decideApproval(true);
assert.equal(useNexus.getState().execution.phase,"executing"); assert.equal(useNexus.getState().approval.status,"approved");
advance(4900); const completed = useNexus.getState().execution;
assert.equal(completed.phase,"complete"); assert.match(completed.result,/S\$2,600\.00/); assert.match(completed.artifacts[0].content,/Updated invoice MS-1026A/); assert.match(completed.artifacts[0].content,/Decision: approved/);
assert.ok(!buildGraph("business",useNexus.getState().approval,[],false,[]).nodes.some(n=>n.type==="approval"));
assert.match(money(2480),/^S\$2,480\.00$/); console.log("PASS · approval gate, continuation, edited proposal and explicit SGD");
useNexus.getState().runCommand("Prepare an attention summary"); advance(8500); assert.match(useNexus.getState().execution.artifacts[0].content,/Updated invoice MS-1026A/); assert.match(useNexus.getState().execution.artifacts[0].content,/S\$2,600\.00/); assert.match(useNexus.getState().execution.artifacts[0].content,/Decision: approved/); console.log("PASS · subsequent results retain the approved snapshot");

reset("business",["sales"]); useNexus.getState().runCommand("Prepare lead follow-ups"); assert.equal(useNexus.getState().execution,null); assert.match(useNexus.getState().notice,/Deploy the Sales/);
reset("business",["finance"]); useNexus.getState().decideApproval(true); assert.equal(useNexus.getState().approval.status,"pending"); assert.equal(useNexus.getState().execution,null);
console.log("PASS · disabled agents cannot execute or fabricate results");

reset("personal"); useNexus.getState().runCommand("Organise my week"); useNexus.getState().openPanel("approvals"); assert.equal(useNexus.getState().workspaceId,"personal"); assert.notEqual(useNexus.getState().panel,"approvals");
useNexus.getState().selectNode("finance"); assert.notEqual(useNexus.getState().selectedId,"finance");
advance(8500); assert.equal(useNexus.getState().execution.phase,"complete"); assert.ok(useNexus.getState().execution.agentIds.every(id=>["personal-finance","travel","daily-life"].includes(id))); assert.doesNotMatch(useNexus.getState().execution.artifacts[0].content,/NEXUS BUSINESS/);
console.log("PASS · cross-workspace navigation and data isolation");

reset("business",["finance"]); useNexus.getState().decideApproval(false); assert.equal(useNexus.getState().execution.phase,"rejected"); advance(10000); assert.equal(useNexus.getState().execution.phase,"rejected");
console.log("PASS · rejection cancels execution"); disconnect(); workforceService.cancel();

const { growNeuralStructure, frame } = sourceModule("components/nexus/scene/neuralGeometry.ts");
const THREE = require("three");
const core = growNeuralStructure("core", "core", "balanced");
const copy = growNeuralStructure("core", "core", "balanced");
const workspace = growNeuralStructure("workspace", "business", "balanced");
const agent = growNeuralStructure("operations", "operations", "balanced");
const endpoint = growNeuralStructure("connector", "xero", "balanced");
const lightweight = growNeuralStructure("core", "core", "performance");
for (const structure of [core,copy,workspace,agent,endpoint,lightweight]) {
  for (const geometry of Object.values(structure)) {
    const positions = geometry.getAttribute("position");
    assert.ok(positions.count > 0);
    assert.ok([...positions.array].every(Number.isFinite), "Procedural geometry must never send NaNs to the GPU");
  }
}
assert.deepEqual(core.lines.getAttribute("position").array,copy.lines.getAttribute("position").array,"Geometry must remain deterministic across state changes");
assert.ok(core.lines.getAttribute("position").count > workspace.lines.getAttribute("position").count);
assert.ok(workspace.lines.getAttribute("position").count > agent.lines.getAttribute("position").count);
assert.ok(agent.lines.getAttribute("position").count > endpoint.lines.getAttribute("position").count);
assert.ok(lightweight.lines.getAttribute("position").count < core.lines.getAttribute("position").count);
assert.ok(core.lines.getAttribute("position").count < 150000, "Keep generated line vertices within the scene budget");
for (const direction of [new THREE.Vector3(0,1,0),new THREE.Vector3(1,0,0),new THREE.Vector3(0,0,1)]) {
  const { u,v } = frame(direction);
  assert.ok(Math.abs(u.dot(direction)) < 1e-8 && Math.abs(v.dot(direction)) < 1e-8);
  assert.ok(u.length() > .99 && v.length() > .99);
}
for (const structure of [core,copy,workspace,agent,endpoint,lightweight]) Object.values(structure).forEach(g=>g.dispose());
console.log("PASS · deterministic finite neural geometry, hierarchy and performance budget");
