import assert from "node:assert/strict";
import { decisionUpdate } from "../lib/nexus/pending-approval-client.ts";
import { useNexus } from "../lib/nexus/store.ts";

// Use the real browser branch of the store, with only its transport replaced.
const originalFetch = globalThis.fetch;
const event = data => "data: " + JSON.stringify(data);
const result = content => event({ type: "command.result", result: { result: { status: "COMPLETED", content } } });
const state = useNexus.getState;
async function send(input) {
  globalThis.fetch = async () => new Response(input);
  await state().runCommand("fixture");
  return state().execution;
}
try {
  globalThis.window = { location: { href: "/app/" } };
  useNexus.setState({ workspaceId: "isolated" });
  const partial = await send(event({ type: "router.started" }) + "\n\n");
  assert.equal(partial.phase, "rejected");
  assert.match(partial.result, /connection closed/);
  assert.equal(state().agentWorkspaceOpen, false);
  assert.equal(state().resultWindowOpen, true);

  const next = await send(result("recovered"));
  assert.equal(next.phase, "complete");
  assert.equal(next.result, "recovered");
  assert.equal(next.verification, undefined);

  const checks = [{ name: "Total", status: "PASS" }];
  const verify = () => event({ type: "verification.completed", payload: { verified: true, checks } });
  const verified = await send(verify() + "\r\n\r\n" + result("finished"));
  assert.deepEqual(verified.verification, { verified: true, checks: ["PASS · Total"] });
  checks.push({ name: "Attachments", status: "FAIL" });
  const mixed = await send(verify() + "\n\n" + result("partial"));
  assert.equal(mixed.verification.verified, false);
  const malformed = await send(event({ type: "command.result", result: {} }));
  assert.equal(malformed.phase, "rejected");

  globalThis.fetch = async () => Response.json({ error: "Rate limit reached" }, { status: 429 });
  await state().runCommand("blocked");
  assert.equal(state().execution.phase, "rejected");
  assert.equal(state().execution.result, "Rate limit reached");
  assert.equal(state().agentWorkspaceOpen, false);

  for (const status of ["NEEDS_INFORMATION", "REQUIRES_CONNECTOR", "PREPARED_ACTION", "CAPABILITY_MISMATCH"]) {
    const incomplete = await send(event({ type: "command.result", result: { result: { status, content: "Next step needed" } } }));
    assert.equal(incomplete.status, status);
  }
  let finish;
  const previous = send(new ReadableStream({ start(controller) { finish = controller; } }));
  state().cancelCurrentExecution();
  assert.equal(state().execution.status, "STOP_REQUESTED");
  assert.match(state().execution.result, /may still complete/);
  await send(result("current"));
  finish.enqueue(new TextEncoder().encode(result("stale") + "\n\n"));
  finish.close();
  await previous;
  assert.equal(state().execution.result, "current");
  const approval = event({ type: "approval.requested", ticket: { pendingActionId: "queued" } });
  const prepared = event({ type: "command.result", result: { result: { status: "PREPARED_ACTION", content: "Review now" } } });
  const review = await send(approval + "\n\n" + prepared);
  assert.equal(review.status, "NEEDS_APPROVAL");
  assert.equal(review.phase, "review");
  assert.equal(review.pendingApproval.pendingActionId, "queued");
  assert.equal(state().agentWorkspaceOpen, true);
  assert.equal(state().resultWindowOpen, false);
  const uncertain = { id: "queued", status: "REVIEW_REQUIRED", summary: "Review", errorMessage: null };
  const updated = decisionUpdate(review, uncertain);
  assert.equal(updated.execution.status, "REVIEW_REQUIRED");
  assert.equal(updated.execution.pendingApproval, null);
  assert.match(updated.execution.result, /record the outcome in Approvals/);
  assert.equal(updated.resultWindowOpen, true);
  assert.deepEqual(decisionUpdate(review, { ...uncertain, id: "other" }), {});
  console.log("PASS · Pending approvals, incomplete task statuses and honest stop requests");
  console.log("PASS · Interrupted and malformed streams, retry, checks, rejection and late events");
} finally {
  globalThis.fetch = originalFetch;
  delete globalThis.window;
}
