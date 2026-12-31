// Pure policy checks, no model calls or network replacements.
import assert from "node:assert/strict";
import { guidedGeminiModels } from "../lib/ai/starter-models.ts";
import { checkCalculatedHandover, draftMatchesFacts, groundingTask, unsupportedDeadline, workerRules } from "../lib/nexus/execution/grounding.ts";
import { spokenWordCount, voiceoverWordRange, addedPromotion, addedRecurrence, countWords, inconsistentPriceLine, responseWordLimit } from "../lib/nexus/execution/response-limits.ts";
import { evaluateBoard } from "../lib/nexus/nexusbot/tic-tac-toe.ts";
import { resolveRunPolicy } from "../lib/nexus/execution/run-policy.ts";

const order = "Draft a shift handover for NX-483. 249 units available, 13 damaged, pickup at 4 pm. Do not send or save.";
const correction = "Revise that same handover. Pickup moved to 5:15 pm.";
assert.equal(groundingTask(order), "draft");
assert.equal(groundingTask(correction), "draft");
assert.equal(groundingTask("What bay is in the saved Second Brain note for NX-619?"), "document");
assert.equal(groundingTask("Search my local workspace files for the sealing label."), "document");
for (const command of ["Open Second Brain", "Send the handover in Gmail", "Search Notion for notes", "Calculate 9*8 for the shift handover"]) {
  assert.equal(groundingTask(command), undefined);
}
const context = { workspaceId: "isolated", userId: "local" };
const tool = ["second_brain.search"];
assert.deepEqual(resolveRunPolicy(context, tool, { enableMemoryMesh: false }).toolKeys, []);
assert.deepEqual(resolveRunPolicy(context, tool, { enableMemoryMesh: true }).toolKeys, tool);
console.log("PASS local routing and disabled memory policy");

for (const detail of ["3:30 PM", "15:30", "3:30 p.m.", "tomorrow", "within 30 minutes", "by noon", "NX-489", "253 boxes", "damaged units discarded", "shipped", "disposed of"]) {
  assert.equal(draftMatchesFacts(detail, order), false, detail);
}
assert.ok(draftMatchesFacts("NX-483 249 13 16:00", order));
assert.ok(draftMatchesFacts("NX-483 249 13 17:15", order + "\n" + correction, correction));
assert.ok(!draftMatchesFacts("NX-483 249 13 4 PM", order + "\n" + correction, correction));
console.log("PASS supplied deadlines, quantities, identifiers and later time corrections");

assert.equal(responseWordLimit("Under 45 words."), 44);
assert.equal(responseWordLimit("Use 45 words maximum."), 45);
assert.equal(responseWordLimit("Maximum 45 words."), 45);
assert.equal(responseWordLimit("Keep it within 30 words."), 30);
assert.equal(responseWordLimit("Under 20 words per caption."), undefined);
assert.equal(responseWordLimit("A list of 5 products"), undefined);
assert.equal(countWords("* **Total** | S$25\n- Confirm"), 3);
assert.ok(unsupportedDeadline("We will update you within 24 hours.", "Draft a support reply."));
assert.ok(unsupportedDeadline("We will call tomorrow.", "Acknowledge receipt."));
assert.ok(!unsupportedDeadline("Within two working days.", "We will reply within two working days."));
assert.ok(!unsupportedDeadline("Pickup Friday 14:00", "Ready Friday 2 pm"));
assert.deepEqual(voiceoverWordRange("Draft a 15-second voiceover under 55 words"), { min: 23, max: 37 });
assert.equal(voiceoverWordRange("Draft a 15 to 20 second voiceover"), undefined);
assert.equal(voiceoverWordRange("Draft a voiceover up to 15 seconds"), undefined);
assert.equal(voiceoverWordRange("Draft a 15-second voiceover under 20 words"), undefined);
assert.equal(spokenWordCount("**Voiceover:** Hello there\nI am here\n\n**On-screen line:** Do not count this"), 5);
assert.equal(spokenWordCount("On-screen: Test\n**Voiceover (15 seconds):**\n[Pause] Hello there"), 2);
console.log("PASS English output limits, spoken word counts and unsupported customer commitments");
assert.doesNotMatch(workerRules("Design an event processing workflow"), /Damaged goods/);
assert.match(workerRules(order), /Damaged goods/);
assert.ok(addedRecurrence("Rewrite this EOD task", "By the end of every day"));
assert.ok(!addedRecurrence("Rewrite the daily task", "By the end of every day"));
assert.ok(!addedRecurrence("Rewrite the task", "Reconcile every item"));
assert.ok(addedPromotion("New workshop", "Starting soon"));
assert.ok(addedPromotion("Paper notebook", "Handcrafted notebook"));
assert.ok(addedPromotion("Introductory clinic", "Free safety check available"));
assert.ok(!addedPromotion("Free delivery", "Free delivery available"));
assert.ok(!addedPromotion("Organic coffee", "Our organic coffee"));
assert.ok(addedPromotion("Write a caption for buns", "Fresh, warm buns"));
assert.ok(!addedPromotion("Fresh fruit", "Try fresh fruit"));
console.log("PASS task-specific guidance and unsupported frequency and marketing claims");
assert.ok(inconsistentPriceLine("Local $26/person × 52 = **$52 total**"));
assert.ok(!inconsistentPriceLine("Local $26/person × 2 = **$52 total**"));
assert.ok(!inconsistentPriceLine("Local $12.50 per seat × 2 = $25.00"));
const moves = evaluateBoard("X to move. Rows XX., OO., ... .");
assert.equal(moves.find(m => m.row === 1 && m.column === 3).outcome, "immediate win");
assert.equal(moves.find(m => m.row === 2 && m.column === 3).outcome, "draw");
assert.equal(moves.filter(m => m.outcome === "loss").length, 3);
assert.deepEqual(moves.filter(m => m.blocksImmediateThreat).map(m => [m.row, m.column]), [[2,3]]);
assert.ok(evaluateBoard("X to move .../.../...").every(m => m.outcome === "draw"));
assert.equal(evaluateBoard("O to move .../.../..."), undefined);
assert.equal(evaluateBoard("O to move XXX/OO./..."), undefined);
assert.equal(evaluateBoard("O to move OO./XX./X..")[0].outcome, "immediate win");
console.log("PASS fare arithmetic and minimax for either player, including terminal and invalid boards");

const { calculatorTool } = await import("../lib/ai/tools/implementations/calculator.tool.ts");
const data = await calculatorTool.execute(context, { expression: "17 * 24 - 13 - 146" });
assert.equal(data.result, 249);
const tools = [{ success: true, toolName: "calculator", data }];
const prompt = "Stockroom handover. 17 cartons of 24. 13 damaged and 146 reserved. Use the calculator.";
const good = "249 units available after excluding the damaged and reserved units.";
const refuseRewrite = async () => { throw Error("Rewrite required"); };
assert.equal(await checkCalculatedHandover(prompt, good, tools, refuseRewrite), good);
for (const invalid of ["249 available, 13 discarded.", "249 due by 3:30 pm.", "200 available.", "No further information."]) {
  await assert.rejects(checkCalculatedHandover(prompt, invalid, tools, refuseRewrite), /Rewrite required/);
}
console.log("PASS unverified stock reports require a rewrite, valid calculated counts pass");

const ids = ["gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.1-flash-image", "gemini-2.5-flash-preview-tts"];
assert.deepEqual(guidedGeminiModels(ids.map(id => ({ id }))), [ids[2], ids[1], ids[0]]);
assert.deepEqual(guidedGeminiModels([{ id: ids[0] }]), [ids[0]]);
assert.deepEqual(guidedGeminiModels([]), []);
console.log("PASS discovery-only Gemini choices and exclusion of image and voice models");
