import "./lib/test-db.mjs";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import {
  evaluateSubscription,
} from "../lib/auth/subscription.ts";
import {
  processStripeWebhookEvent,
  syncInvoicePaid,
  syncInvoicePaymentFailed,
  syncSubscriptionState,
} from "../lib/stripe/service.ts";
import {
  getStripeSecretKey,
  getStripePriceId,
  getStripeWebhookSecret,
  isStripeConfigured,
} from "../lib/stripe/client.ts";
import {
  getUserDetailForAdmin,
  listUsersForAdmin,
} from "../lib/auth/admin-service.ts";

process.env.STRIPE_PRICE_ID = "price_monthly_29";
const db = new PrismaClient();

async function runTests() {
  console.log("=== STARTING NEXUS STRIPE SUBSCRIPTION TEST SUITE ===");

  const testRunId = `test_${Date.now()}`;
  const testUserId = `usr_stripe_test_${testRunId}`;
  const testBannedUserId = `usr_banned_test_${testRunId}`;
  const testStripeCustomer = `cus_test_${testRunId}`;
  const testStripeSubscription = `sub_test_${testRunId}`;
  const testStripeInvoiceId = `in_test_${testRunId}`;

  try {
    // ---------------------------------------------------------
    // 1. Pure Subscription Evaluation Logic (Stripe & Trial)
    // ---------------------------------------------------------
    console.log("\n[1] Testing Pure Subscription Evaluation Logic...");

    // A. Active 72-hour trial grants access even without Stripe
    const activeTrialUser = {
      id: "u1",
      accessStatus: "ACTIVE",
      subscriptionStatus: "INACTIVE",
      subscriptionExpiresAt: null,
      trialStartedAt: new Date(),
      trialEndsAt: new Date(Date.now() + 48 * 3600 * 1000), // +48h
    };
    const evalTrial = evaluateSubscription(activeTrialUser);
    assert.equal(evalTrial.isAllowed, true, "Active trial should allow access");
    assert.equal(evalTrial.trialStatus, "ACTIVE", "Trial status should be ACTIVE");
    assert.equal(evalTrial.effectiveStatus, "TRIAL_ACTIVE");

    // B. Expired trial with no Stripe subscription blocks access
    const expiredTrialUser = {
      id: "u2",
      accessStatus: "ACTIVE",
      subscriptionStatus: "INACTIVE",
      subscriptionExpiresAt: null,
      trialStartedAt: new Date(Date.now() - 96 * 3600 * 1000),
      trialEndsAt: new Date(Date.now() - 24 * 3600 * 1000), // expired 24h ago
    };
    const evalExpiredTrial = evaluateSubscription(expiredTrialUser);
    assert.equal(evalExpiredTrial.isAllowed, false, "Expired trial must block access");
    assert.equal(evalExpiredTrial.hasActiveSubscription, false);
    assert.equal(evalExpiredTrial.reason, "TRIAL_EXPIRED");

    // C. Active Stripe subscription grants access
    const activeStripeUser = {
      id: "u3",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 28 * 24 * 3600 * 1000), // +28 days
      stripeSubscriptionId: "sub_123",
      stripeCustomerId: "cus_123",
    };
    const evalStripe = evaluateSubscription(activeStripeUser);
    assert.equal(evalStripe.isAllowed, true, "Active Stripe subscription must grant access");
    assert.equal(evalStripe.hasActiveSubscription, true);

    // D. Scheduled cancellation retains access until paid-through date
    const cancelingStripeUser = {
      id: "u4",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 15 * 24 * 3600 * 1000), // +15 days left
      stripeSubscriptionId: "sub_123",
      stripeCancelAtPeriodEnd: true,
      stripeCurrentPeriodEnd: new Date(Date.now() + 15 * 24 * 3600 * 1000),
    };
    const evalCanceling = evaluateSubscription(cancelingStripeUser);
    assert.equal(evalCanceling.isAllowed, true, "Scheduled cancellation retains access until period end");
    assert.equal(evalCanceling.hasActiveSubscription, true);
    assert.equal(evalCanceling.stripeCancelAtPeriodEnd, true);

    // E. Scheduled cancellation past expiry date blocks access
    const pastCancelingUser = {
      id: "u5",
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() - 3600 * 1000), // expired 1h ago
      stripeSubscriptionId: "sub_123",
      stripeCancelAtPeriodEnd: true,
      stripeCurrentPeriodEnd: new Date(Date.now() - 3600 * 1000),
    };
    const evalPastCanceling = evaluateSubscription(pastCancelingUser);
    assert.equal(evalPastCanceling.isAllowed, false, "Past-expiry cancelled subscription must block access");

    // F. Administrative restriction (BANNED/SUSPENDED) overrides active Stripe subscription
    const bannedWithStripe = {
      id: "u6",
      accessStatus: "BANNED",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
      stripeSubscriptionId: "sub_123",
    };
    const evalBanned = evaluateSubscription(bannedWithStripe);
    assert.equal(evalBanned.isAllowed, false, "Banned user must NEVER bypass access gate");
    assert.equal(evalBanned.reason, "BANNED");

    console.log("✓ Evaluation rules verified: active trial, expired trial gate, active Stripe, scheduled cancellation, and admin precedence.");

    // ---------------------------------------------------------
    // 2. Stripe Client Configuration Verification
    // ---------------------------------------------------------
    console.log("\n[2] Testing Stripe Client Configuration Helpers...");
    const isConfigured = isStripeConfigured();
    console.log(`Stripe client configured status: ${isConfigured}`);

    try {
      getStripeSecretKey();
      console.log("Stripe secret key is present in environment.");
    } catch (err) {
      assert.ok(err.message.includes("STRIPE_SECRET_KEY"));
      console.log("Stripe secret key getter correctly threw when unconfigured.");
    }

    try {
      getStripePriceId();
      console.log("Stripe price ID is present in environment.");
    } catch (err) {
      assert.ok(err.message.includes("STRIPE_PRICE_ID"));
      console.log("Stripe price ID getter correctly threw when unconfigured.");
    }

    try {
      getStripeWebhookSecret();
      console.log("Stripe webhook secret is present in environment.");
    } catch (err) {
      assert.ok(err.message.includes("STRIPE_WEBHOOK_SECRET"));
      console.log("Stripe webhook secret getter correctly threw when unconfigured.");
    }
    console.log("✓ Stripe configuration getters verified.");

    // ---------------------------------------------------------
    // 3. Database Fixture Creation
    // ---------------------------------------------------------
    console.log("\n[3] Creating Database Fixtures for Webhook & Lifecycle Verification...");

    const createdUser = await db.user.create({
      data: {
        id: testUserId,
        email: `${testRunId}@example.com`,
        username: `user_${testRunId}`,
        firebaseUid: `fb_${testRunId}`,
        accessStatus: "PENDING_APPROVAL",
        subscriptionStatus: "INACTIVE",
        trialEndsAt: new Date(Date.now() - 24 * 3600 * 1000), // expired trial
      },
    });

    const createdBannedUser = await db.user.create({
      data: {
        id: testBannedUserId,
        email: `banned_${testRunId}@example.com`,
        username: `banned_${testRunId}`,
        firebaseUid: `fb_banned_${testRunId}`,
        accessStatus: "BANNED",
        subscriptionStatus: "REVOKED",
        trialEndsAt: new Date(Date.now() - 24 * 3600 * 1000),
      },
    });

    assert.ok(createdUser);
    assert.ok(createdBannedUser);
    console.log("✓ Test users created successfully.");

    // ---------------------------------------------------------
    // 4. Webhook Lifecycle: invoice.paid
    // ---------------------------------------------------------
    console.log("\n[4] Testing Webhook: invoice.paid Extends Period & Activates Access...");

    const periodEndSeconds = Math.floor(Date.now() / 1000) + 30 * 24 * 3600; // +30 days
    const mockPaidInvoice = {
      id: testStripeInvoiceId,
      customer: testStripeCustomer,
      subscription: testStripeSubscription,
      amount_paid: 2900,
      amount_due: 2900,
      currency: "usd",
      status: "paid",
      hosted_invoice_url: `https://invoice.stripe.com/i/${testStripeInvoiceId}`,
      invoice_pdf: `https://invoice.stripe.com/i/${testStripeInvoiceId}/pdf`,
      period_start: Math.floor(Date.now() / 1000),
      period_end: periodEndSeconds,
      status_transitions: {
        paid_at: Math.floor(Date.now() / 1000),
      },
      lines: {
        data: [
          {
            type: "subscription",
            price: { id: "price_monthly_29" },
            period: {
              start: Math.floor(Date.now() / 1000),
              end: periodEndSeconds,
            },
          },
        ],
      },
      subscription_details: {
        metadata: { userId: testUserId },
      },
      metadata: { userId: testUserId },
    };

    // Map customer to testUser
    await db.user.update({
      where: { id: testUserId },
      data: { stripeCustomerId: testStripeCustomer },
    });

    await syncInvoicePaid(mockPaidInvoice);

    // Verify User record updated
    const updatedUser = await db.user.findUnique({
      where: { id: testUserId },
      include: { stripeInvoices: true },
    });

    assert.ok(updatedUser);
    assert.equal(updatedUser.subscriptionStatus, "ACTIVE", "Subscription must be set to ACTIVE");
    assert.equal(updatedUser.accessStatus, "ACTIVE", "Access status must be activated");
    assert.equal(updatedUser.stripeSubscriptionId, testStripeSubscription);
    assert.ok(updatedUser.subscriptionExpiresAt);
    assert.equal(
      Math.floor(new Date(updatedUser.subscriptionExpiresAt).getTime() / 1000),
      periodEndSeconds,
      "Expiry must match Stripe period_end"
    );

    // Verify SubscriptionInvoice record
    assert.equal(updatedUser.stripeInvoices.length, 1);
    const recordedInvoice = updatedUser.stripeInvoices[0];
    assert.equal(recordedInvoice.stripeInvoiceId, testStripeInvoiceId);
    assert.equal(recordedInvoice.amountPaidCents, 2900);
    assert.equal(recordedInvoice.currency, "usd");
    assert.equal(recordedInvoice.status, "paid");
    assert.equal(recordedInvoice.hostedInvoiceUrl, mockPaidInvoice.hosted_invoice_url);
    console.log("✓ invoice.paid verified: access activated, period extended, invoice recorded.");

    // ---------------------------------------------------------
    // 5. Security Check: invoice.paid Never Unbans Banned Account
    // ---------------------------------------------------------
    console.log("\n[5] Testing Security Check: Banned User Never Unbanned By Stripe Payment...");

    await db.user.update({
      where: { id: testBannedUserId },
      data: { stripeCustomerId: `cus_banned_${testRunId}` },
    });

    const mockBannedPaidInvoice = {
      ...mockPaidInvoice,
      id: `in_banned_${testRunId}`,
      customer: `cus_banned_${testRunId}`,
      subscription: `sub_banned_${testRunId}`,
      metadata: { userId: testBannedUserId },
      subscription_details: { metadata: { userId: testBannedUserId } },
    };

    await syncInvoicePaid(mockBannedPaidInvoice);

    const recheckBanned = await db.user.findUnique({ where: { id: testBannedUserId } });
    assert.equal(recheckBanned.accessStatus, "BANNED", "Banned status must REMAIN BANNED");
    console.log("✓ Administrative lockout precedence verified: payment does not override ban.");

    // ---------------------------------------------------------
    // 6. Webhook Lifecycle: invoice.payment_failed
    // ---------------------------------------------------------
    console.log("\n[6] Testing Webhook: invoice.payment_failed Does Not Extend Access...");

    const failedInvoiceId = `in_failed_${testRunId}`;
    const previousExpiry = updatedUser.subscriptionExpiresAt;

    const mockFailedInvoice = {
      id: failedInvoiceId,
      customer: testStripeCustomer,
      subscription: testStripeSubscription,
      amount_paid: 0,
      amount_due: 2900,
      currency: "usd",
      status: "open",
      hosted_invoice_url: `https://invoice.stripe.com/i/${failedInvoiceId}`,
      period_start: Math.floor(Date.now() / 1000),
      period_end: Math.floor(Date.now() / 1000) + 60 * 24 * 3600, // Attempted renewal
      lines: mockPaidInvoice.lines,
      last_finalization_error: {
        message: "Your card was declined.",
      },
      metadata: { userId: testUserId },
      subscription_details: { metadata: { userId: testUserId } },
    };

    await syncInvoicePaymentFailed(mockFailedInvoice);

    const userAfterFailed = await db.user.findUnique({
      where: { id: testUserId },
      include: { stripeInvoices: true },
    });

    // Verify expiry was NOT extended
    assert.equal(
      userAfterFailed.subscriptionExpiresAt.toISOString(),
      previousExpiry.toISOString(),
      "Failed invoice must not extend subscription period"
    );

    // Verify failed invoice is recorded in DB
    const failedRecord = userAfterFailed.stripeInvoices.find((i) => i.stripeInvoiceId === failedInvoiceId);
    assert.ok(failedRecord, "Failed invoice record must be persisted");
    assert.equal(failedRecord.status, "failed");
    assert.equal(failedRecord.failureReason, "Your card was declined.");
    console.log("✓ invoice.payment_failed verified: access not extended, failure reason logged.");

    // ---------------------------------------------------------
    // 7. Webhook Lifecycle: customer.subscription.updated (Cancellation Scheduled)
    // ---------------------------------------------------------
    console.log("\n[7] Testing Webhook: Scheduled Cancellation Preserves Period...");

    const mockSubscriptionUpdated = {
      id: testStripeSubscription,
      customer: testStripeCustomer,
      status: "active",
      cancel_at_period_end: true,
      current_period_end: periodEndSeconds,
      items: {
        data: [{ price: { id: "price_monthly_29" } }],
      },
      metadata: { userId: testUserId },
    };

    await syncSubscriptionState(mockSubscriptionUpdated);

    const userAfterCancel = await db.user.findUnique({ where: { id: testUserId } });
    assert.equal(userAfterCancel.stripeCancelAtPeriodEnd, true, "stripeCancelAtPeriodEnd must be true");
    assert.equal(userAfterCancel.subscriptionStatus, "ACTIVE", "Status remains ACTIVE through period");
    console.log("✓ Scheduled cancellation verified: cancel_at_period_end synced while keeping ACTIVE status.");

    // ---------------------------------------------------------
    // 8. Webhook Idempotency Check
    // ---------------------------------------------------------
    console.log("\n[8] Testing Webhook Idempotency (processStripeWebhookEvent)...");

    const mockWebhookEvent = {
      id: `evt_test_${testRunId}`,
      type: "customer.subscription.updated",
      data: {
        object: mockSubscriptionUpdated,
      },
    };

    // First call processes event
    const firstResult = await processStripeWebhookEvent(mockWebhookEvent);
    assert.equal(firstResult.received, true);

    // Second call with same event ID is recognized as idempotent duplicate
    const secondResult = await processStripeWebhookEvent(mockWebhookEvent);
    assert.equal(secondResult.received, true);
    assert.equal(secondResult.idempotent, true, "Duplicate event must return idempotent: true");

    // Verify event is in StripeWebhookEvent table
    const storedEvent = await db.stripeWebhookEvent.findUnique({
      where: { id: mockWebhookEvent.id },
    });
    assert.ok(storedEvent);
    assert.equal(storedEvent.status, "PROCESSED");
    console.log("✓ Webhook idempotency verified: duplicate event detected and handled without re-mutation.");

    // ---------------------------------------------------------
    // 9. Admin Detail & User Listing Integration
    // ---------------------------------------------------------
    console.log("\n[9] Testing Admin Service Integration...");

    const adminUserDetail = await getUserDetailForAdmin(testUserId);
    assert.ok(adminUserDetail.user);
    assert.equal(adminUserDetail.user.stripeCustomerId, testStripeCustomer);
    assert.equal(adminUserDetail.user.stripeSubscriptionId, testStripeSubscription);
    assert.equal(adminUserDetail.user.stripeCancelAtPeriodEnd, true);
    assert.ok(adminUserDetail.user.stripeInvoices);
    assert.equal(adminUserDetail.user.stripeInvoices.length, 2);

    const adminUserList = await listUsersForAdmin({ search: testRunId });
    const foundInList = adminUserList.users.find((u) => u.id === testUserId);
    assert.ok(foundInList);
    assert.equal(foundInList.stripeCustomerId, testStripeCustomer);
    assert.equal(foundInList.stripeCancelAtPeriodEnd, true);
    console.log("✓ Admin panel data verified: customer ID, subscription ID, invoices, and cancellation state included.");

    console.log("\n=======================================================");
    console.log("ALL STRIPE SUBSCRIPTION TESTS PASSED SUCCESSFULLY! ✓");
    console.log("=======================================================\n");
  } finally {
    // Cleanup test data
    console.log("Cleaning up test records...");
    try {
      await db.subscriptionInvoice.deleteMany({
        where: { userId: { in: [testUserId, testBannedUserId] } },
      });
      await db.stripeWebhookEvent.deleteMany({
        where: { id: { contains: testRunId } },
      });
      await db.user.deleteMany({
        where: { id: { in: [testUserId, testBannedUserId] } },
      });
      await db.$disconnect();
    } catch (cleanupErr) {
      console.warn("Cleanup warning:", cleanupErr.message);
    }
    console.log("Cleanup complete.");
  }
}

runTests().catch((err) => {
  console.error("\n❌ TEST SUITE FAILED:", err);
  process.exit(1);
});
