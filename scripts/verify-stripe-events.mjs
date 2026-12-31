import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { db } from "../lib/auth/db.ts";
import { createSubscriptionCheckoutSession, processStripeWebhookEvent } from "../lib/stripe/service.ts";
import { getStripeClient, isStripeConfigured } from "../lib/stripe/client.ts";
import { readStripeWebhook } from "../lib/stripe/webhook.ts";

const priceId = "price_fixture";
process.env.STRIPE_PRICE_ID = priceId;
process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixture";
process.env.APP_URL = "https://example.invalid";
const sent = [];
const fake = async id => { sent.push(id); };
const pay = (n, invoice = n) => ({
  id: "evt_test_" + n,
  type: "invoice.paid",
  created: 1770000000,
  data: { object: {
    id: "in_test_" + invoice, customer: "cus_fixture", subscription: "sub_fixture",
    period_start: 1770000000, period_end: 1780000000 + n * 1000,
    lines: { data: [{
      price: { id: priceId }, type: "subscription",
      period: { start: 1770000000, end: 1780000000 + n * 1000 },
    }] },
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

  const snapshot = (id, created, end, cancel) => ({
    id, created, type: "customer.subscription.updated",
    data: { object: {
      id: "sub_fixture", customer: "cus_fixture", status: "active", cancel_at_period_end: cancel,
      items: { data: [{ current_period_end: end, price: { id: priceId } }] },
    } },
  });
  const currentEnd = pay(5).data.object.period_end;
  await processStripeWebhookEvent(snapshot("evt_cancel", 1770000005, currentEnd, true), fake);
  const older = pay(0);
  older.data.object.subscription = "sub_previous";
  await processStripeWebhookEvent(older, fake);
  await processStripeWebhookEvent(snapshot("evt_old", 1770000001, currentEnd, false), fake);
  await processStripeWebhookEvent(snapshot("evt_short", 1770000006, currentEnd - 100, false), fake);
  const kept = await db.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(kept.subscriptionExpiresAt.getTime(), currentEnd * 1000);
  assert.equal(kept.stripeCurrentPeriodEnd.getTime(), currentEnd * 1000);
  assert.equal(kept.stripeSubscriptionId, "sub_fixture");
  assert.equal(kept.stripeCancelAtPeriodEnd, true);
  assert.equal(sent.length, 3);
  assert.ok((await db.subscriptionInvoice.findUniqueOrThrow({ where: { stripeInvoiceId: "in_test_0" } })).paidAt);
  console.log("PASS · an older paid cycle and stale snapshots preserve access and cancellation while recording the payment");

  await db.user.update({ where: { id: user.id }, data: { accessStatus: "SUSPENDED", subscriptionStatus: "REVOKED" } });
  await processStripeWebhookEvent(pay(6), fake);
  const restricted = await db.user.findUnique({ where: { id: user.id } });
  assert.equal(restricted.accessStatus, "SUSPENDED");
  assert.equal(restricted.subscriptionStatus, "REVOKED");
  assert.equal(sent.length, 3);
  console.log("PASS · existing restrictions survive a payment");

  const account = await db.user.create({ data: {
    firebaseUid: "firebase_second", email: "second@example.invalid", stripeCustomerId: "cus_second",
  } });
  const currentAccount = async () => db.user.findUniqueOrThrow({ where: { id: account.id } });
  const nextEnd = Math.floor(Date.now() / 1000) + 86400;
  const first = snapshot("evt_pre_payment", 1770000008, nextEnd, false);
  Object.assign(first.data.object, { id: "sub_second", customer: "cus_second" });
  await processStripeWebhookEvent(first, fake);
  assert.equal((await currentAccount()).subscriptionExpiresAt, null, "a billing snapshot alone cannot activate access");
  const renewal = pay(15);
  const obj = renewal.data.object;
  delete obj.subscription;
  obj.customer = "cus_second";
  obj.parent = { subscription_details: { subscription: "sub_second", metadata: { userId: account.id } } };
  obj.lines.data = [
    { price: { id: "price_other" }, period: { start: nextEnd - 10000, end: nextEnd + 50000 } },
    { pricing: { price_details: { price: priceId } }, period: { start: nextEnd - 864000, end: nextEnd },
      parent: { subscription_item_details: { subscription: "sub_second" } } },
  ];
  const unrelated = structuredClone(renewal);
  unrelated.id = "evt_unrelated";
  unrelated.data.object.lines.data.pop();
  await processStripeWebhookEvent(unrelated, fake);
  const oneOff = structuredClone(renewal);
  oneOff.id = "evt_one_off";
  delete oneOff.data.object.parent;
  await processStripeWebhookEvent(oneOff, fake);
  assert.equal((await currentAccount()).subscriptionExpiresAt, null);
  assert.equal(await db.subscriptionInvoice.count({ where: { userId: account.id } }), 0);
  const malformed = structuredClone(renewal);
  delete malformed.data.object.lines.data[1].period;
  await assert.rejects(processStripeWebhookEvent(malformed, fake), /period/);
  assert.equal(await get(malformed.id), null);
  const wrong = structuredClone(renewal);
  wrong.data.object.parent.subscription_details.metadata.userId = user.id;
  await assert.rejects(processStripeWebhookEvent(wrong, fake), /ownership/);
  assert.equal((await currentAccount()).subscriptionExpiresAt, null);
  await processStripeWebhookEvent(renewal, fake);
  assert.equal((await currentAccount()).subscriptionExpiresAt.getTime(), nextEnd * 1000);
  assert.equal(sent.length, 4);
  console.log("PASS · only the configured subscription price and matching ownership grant the exact paid period");

  const nextCycle = structuredClone(first);
  nextCycle.id = "evt_past_due";
  nextCycle.created++;
  nextCycle.data.object.status = "past_due";
  nextCycle.data.object.items.data[0].current_period_end = nextEnd + 86400;
  await processStripeWebhookEvent(nextCycle, fake);
  const failed = structuredClone(renewal);
  failed.id = "evt_recoverable";
  failed.type = "invoice.payment_failed";
  Object.assign(failed.data.object, { id: "in_recoverable", status: "open", amount_paid: 0 });
  failed.data.object.lines.data[1].period = { start: nextEnd, end: nextEnd + 86400 };
  await processStripeWebhookEvent(failed, fake);
  assert.equal((await currentAccount()).subscriptionExpiresAt.getTime(), nextEnd * 1000);
  assert.equal((await currentAccount()).stripeCurrentPeriodEnd.getTime(), (nextEnd + 86400) * 1000);
  await processStripeWebhookEvent({
    id: "evt_old_checkout", type: "checkout.session.completed", data: { object: {
      mode: "subscription", client_reference_id: account.id, subscription: "sub_old", customer: "cus_stale",
    } },
  }, fake);
  assert.equal((await currentAccount()).stripeSubscriptionId, "sub_second");
  assert.equal((await currentAccount()).stripeCustomerId, "cus_second");
  const recovered = structuredClone(failed);
  recovered.id = "evt_recovered";
  recovered.type = "invoice.paid";
  Object.assign(recovered.data.object, { status: "paid", amount_paid: 2900 });
  await processStripeWebhookEvent(recovered, fake);
  assert.equal((await currentAccount()).subscriptionExpiresAt.getTime(), (nextEnd + 86400) * 1000);
  const receipt = await db.subscriptionInvoice.findUniqueOrThrow({ where: { stripeInvoiceId: "in_recoverable" } });
  assert.equal(receipt.failureReason, null);
  assert.equal(sent.length, 5);
  console.log("PASS · failed renewal retains the paid date, late checkout cannot remap it, settlement clears failure");

  // The SDK is stubbed locally. No outbound request or live account is used.
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_placeholder";
  assert.equal(isStripeConfigured(), false);
  await assert.rejects(createSubscriptionCheckoutSession(account.id), { status: 503 });
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fixture";
  const stripe = getStripeClient();
  await db.user.update({ where: { id: user.id }, data: { accessStatus: "ACTIVE" } });
  await assert.rejects(createSubscriptionCheckoutSession(user.id), { status: 403 });
  const buyer = await db.user.create({ data: { firebaseUid: "fb_buyer", email: "buyer@example.invalid" } });
  let attempts = 0;
  let active = false;
  let open;
  stripe.customers.create = async (params, options) => {
    attempts++;
    assert.ok(options.idempotencyKey);
    assert.equal(params.metadata.firebaseUid, buyer.firebaseUid);
    return { id: "cus_buyer" };
  };
  stripe.customers.retrieve = async id => ({ id });
  stripe.subscriptions.list = async params => {
    assert.equal(params.customer, "cus_buyer");
    assert.equal(params.price, priceId);
    return { data: active ? [{ status: "past_due" }] : [] };
  };
  stripe.checkout.sessions.list = async () => ({ data: open ? [open] : [] });
  let sessions = 0;
  stripe.checkout.sessions.create = async (params, options) => {
    sessions++;
    assert.ok(options.idempotencyKey);
    assert.deepEqual(params.line_items, [{ price: priceId, quantity: 1 }]);
    open = { ...params, id: "cs_one", url: "https://checkout.example.invalid/one" };
    return open;
  };
  const checkout = await createSubscriptionCheckoutSession(buyer.id);
  assert.deepEqual(await createSubscriptionCheckoutSession(buyer.id), checkout);
  active = true;
  await assert.rejects(createSubscriptionCheckoutSession(buyer.id), { status: 409 });
  stripe.customers.retrieve = async () => { throw new Error("temporary provider failure"); };
  await assert.rejects(createSubscriptionCheckoutSession(buyer.id), /temporary provider failure/);
  assert.equal(attempts, 1);
  assert.equal(sessions, 1);
  console.log("PASS · checkout reuses open sessions and blocks duplicate billing, revoked users and incomplete setup");

  // Use the real SDK verifier with a synthetic secret and no external calls.
  const verify = (payload, body = payload) => {
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
    return readStripeWebhook(new Request("https://example.invalid/api/webhooks/stripe", {
      method: "POST", headers: { "stripe-signature": signature }, body,
    }));
  };
  const payload = JSON.stringify({ ...pay(50), livemode: false, description: "Receipt · SGD" });
  assert.equal((await verify(payload)).id, pay(50).id);
  assert.equal((await verify(payload, payload + " ")).status, 400);
  assert.equal((await verify(JSON.stringify({ ...pay(50), livemode: true }))).status, 400);
  assert.equal((await verify(payload, "x".repeat(1024 * 1024 + 1))).status, 413);
  console.log("PASS · Stripe signature checks preserve raw bytes, reject mode mismatch and bound request size");
} finally {
  await db.$disconnect();
}
