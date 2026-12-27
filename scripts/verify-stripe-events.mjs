import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { db } from "../lib/auth/db.ts";
import { processStripeWebhookEvent } from "../lib/stripe/service.ts";

const sent = [];
const fake = async id => { sent.push(id); };
const pay = (n, invoice = n) => ({
  id: "evt_test_" + n,
  type: "invoice.paid",
  created: 1770000000,
  data: { object: {
    id: "in_test_" + invoice, customer: "cus_fixture", subscription: "sub_fixture",
    period_start: 1770000000, period_end: 1780000000 + n * 1000,
    status: "paid", amount_paid: 2900, amount_due: 2900, currency: "usd",
  } },
});
const get = id => db.stripeWebhookEvent.findUnique({ where: { id } });
try {
  const user = await db.user.create({ data: {
    firebaseUid: "fixture", email: "test@example.invalid", stripeCustomerId: "cus_fixture",
  } });
  const concurrent = await Promise.all([1, 2, 3, 4].map(() => processStripeWebhookEvent(pay(1), fake)));
  assert.equal(concurrent.filter(x => x.idempotent).length, 3);
  assert.equal(await db.subscriptionInvoice.count(), 1);
  assert.equal(await db.adminAuditLog.count(), 1);
  assert.equal((await get(pay(1).id)).status, "PROCESSED");
  assert.deepEqual(sent, ["in_test_1"]);
  await processStripeWebhookEvent(pay(2, 1), fake);
  assert.equal(await db.adminAuditLog.count(), 1, "another event for a paid invoice cannot trigger a second activation");
  assert.equal(sent.length, 1);
  assert.ok(!(await get(pay(1).id)).payloadJson.includes(user.email));
  console.log("PASS · concurrent duplicate and distinct event for one invoice produce one receipt and audit");

  const delayedFailure = pay(7, 1);
  delayedFailure.type = "invoice.payment_failed";
  Object.assign(delayedFailure.data.object, { status: "open", amount_paid: 0, period_end: 1780001000 });
  await processStripeWebhookEvent(delayedFailure, fake);
  const paid = await db.subscriptionInvoice.findUniqueOrThrow({ where: { stripeInvoiceId: "in_test_1" } });
  assert.equal(paid.status, "paid");
  assert.equal(paid.amountPaidCents, 2900);
  assert.equal(sent.length, 1);
  // An event ID is bound to one kind of notification, even after the transaction commits.
  await assert.rejects(processStripeWebhookEvent({ ...delayedFailure, id: pay(1).id }, fake), /Mismatched billing event type/);
  assert.equal((await get(pay(1).id)).type, "invoice.paid");
  console.log("PASS · late failure preserves a paid invoice and event IDs cannot change type");

  const expiry = (await db.user.findUnique({ where: { id: user.id } })).subscriptionExpiresAt;
  await db.$executeRawUnsafe("CREATE TRIGGER interrupt_test BEFORE INSERT ON AdminAuditLog BEGIN SELECT RAISE(ABORT, 'fixture interruption'); END");
  await assert.rejects(processStripeWebhookEvent(pay(3), fake));
  assert.equal(await get(pay(3).id), null);
  assert.equal(await db.subscriptionInvoice.count(), 1);
  assert.deepEqual((await db.user.findUnique({ where: { id: user.id } })).subscriptionExpiresAt, expiry);
  assert.equal(sent.length, 1);
  await db.$executeRawUnsafe("DROP TRIGGER interrupt_test");
  await processStripeWebhookEvent(pay(3), fake);
  assert.equal(await db.subscriptionInvoice.count(), 2);
  assert.equal(await db.adminAuditLog.count(), 2);
  assert.equal(sent.length, 2);
  console.log("PASS · interrupted transaction rolls back every write, retry commits once");

  const current = pay(4);
  await db.$executeRawUnsafe("CREATE TRIGGER stop_dispatch BEFORE UPDATE OF status ON StripeWebhookEvent WHEN NEW.status='DISPATCHING' BEGIN SELECT RAISE(ABORT, 'fixture interruption'); END");
  await assert.rejects(processStripeWebhookEvent(current, fake));
  assert.equal((await get(current.id)).status, "PENDING_EFFECTS");
  assert.equal(await db.adminAuditLog.count(), 3);
  assert.equal(sent.length, 2);
  await db.$executeRawUnsafe("DROP TRIGGER stop_dispatch");
  await db.$disconnect();
  await processStripeWebhookEvent(current, fake);
  assert.equal(sent.length, 3);
  assert.equal(await db.adminAuditLog.count(), 3);
  await processStripeWebhookEvent(pay(5), async () => { throw new Error("uncertain provider response"); });
  assert.equal((await get(pay(5).id)).status, "REVIEW_REQUIRED");
  await processStripeWebhookEvent(pay(5), fake);
  assert.equal(sent.length, 3, "ambiguous results are not re-sent");
  console.log("PASS · post-commit replay resumes pending effects, ambiguous delivery requires review");

  await db.user.update({ where: { id: user.id }, data: { accessStatus: "SUSPENDED", subscriptionStatus: "REVOKED" } });
  await processStripeWebhookEvent(pay(6), fake);
  const restricted = await db.user.findUnique({ where: { id: user.id } });
  assert.equal(restricted.accessStatus, "SUSPENDED");
  assert.equal(restricted.subscriptionStatus, "REVOKED");
  assert.equal(sent.length, 3);
  console.log("PASS · existing restrictions survive a payment");
} finally {
  await db.$disconnect();
}
