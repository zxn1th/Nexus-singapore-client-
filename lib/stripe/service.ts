import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { getStripeClient, getStripePriceId, hasStripeSecretKey, isStripeConfigured } from "./client.ts";
import { formatStripeAmount } from "./amounts.ts";
import { db } from "../auth/db.ts";
import { evaluateSubscription } from "../auth/subscription.ts";
import { adminAuth } from "../auth/admin.ts";
import type { Prisma } from "@prisma/client";

export class BillingRequestError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Returns the canonical application base URL for redirects.
 */
export function getAppBaseUrl(): string {
  const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_ORIGIN;
  const live = process.env.STRIPE_SECRET_KEY?.trim().includes("_live_");
  const fallback = process.env.NODE_ENV !== "production" && !live ? "http://localhost:3000" : "";
  const url = URL.parse(configured?.trim() || fallback);
  const loopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      (loopback ? live || !["http:", "https:"].includes(url.protocol) : url.protocol !== "https:")) {
    throw new BillingRequestError(503, "Ask your administrator to configure the billing return address.");
  }
  return url.origin;
}

function requestKey(operation: string, ...parts: unknown[]) {
  // Stripe retains idempotency keys. Keep personal data out of them.
  return operation + "-" + createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/**
 * Creates or retrieves a Stripe Customer mapped to a NEXUS User.
 */
export async function getOrCreateStripeCustomer(userId: string): Promise<string> {
  const stripe = getStripeClient();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, firebaseUid: true, email: true, displayName: true, stripeCustomerId: true },
  });

  if (!user) {
    throw new Error(`NEXUS user ${userId} not found.`);
  }

  // Timeouts and provider errors must leave the existing billing relationship intact.
  if (user.stripeCustomerId) {
    const existing = await stripe.customers.retrieve(user.stripeCustomerId);
    if (!existing.deleted) return existing.id;
  }

  const customer = await stripe.customers.create({
    email: user.email,
    name: user.displayName || undefined,
    metadata: { userId: user.id, firebaseUid: user.firebaseUid },
  }, { idempotencyKey: requestKey("customer", user.id, user.stripeCustomerId) });

  const updated = await db.user.updateMany({
    where: { id: user.id, stripeCustomerId: user.stripeCustomerId },
    data: { stripeCustomerId: customer.id },
  });
  if (updated.count) return customer.id;
  const current = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { stripeCustomerId: true } });
  if (!current.stripeCustomerId) throw new Error("Billing profile changed. Retry checkout.");
  return current.stripeCustomerId;
}

/**
 * Creates a Stripe Checkout Session in subscription mode for the $29/month plan.
 */
export async function createSubscriptionCheckoutSession(userId: string): Promise<{
  url: string;
  sessionId: string;
  alreadySubscribed?: boolean;
}> {
  // Paid access is granted by verified webhooks. Do not take a payment if we cannot verify it.
  if (!isStripeConfigured()) {
    throw new BillingRequestError(503, "Subscription checkout is unavailable. Ask your administrator to finish Stripe checkout and webhook setup.");
  }
  const stripe = getStripeClient();
  const priceId = getStripePriceId();
  const appUrl = getAppBaseUrl();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      accountStatus: true,
      accessStatus: true,
      subscriptionStatus: true,
      subscriptionExpiresAt: true,
      trialStartedAt: true,
      trialEndsAt: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
    },
  });

  if (!user) {
    throw new Error("Authenticated user record not found.");
  }

  // Check administrative restrictions
  if (user.accountStatus !== "ACTIVE" || user.subscriptionStatus === "REVOKED" ||
      ["BANNED", "SUSPENDED", "REJECTED"].includes(user.accessStatus)) {
    throw new BillingRequestError(403, "This account is restricted by an administrator and cannot initiate subscription checkout.");
  }

  // Check if user already holds a valid, paid unexpired subscription
  const evaluation = evaluateSubscription(user);
  if (evaluation.effectiveStatus === "SUBSCRIPTION_ACTIVE" && user.subscriptionExpiresAt && user.subscriptionExpiresAt > new Date()) {
    return {
      url: `${appUrl}/app`,
      sessionId: "",
      alreadySubscribed: true,
    };
  }

  // Retrieve or create Stripe customer
  const customerId = await getOrCreateStripeCustomer(user.id);

  // Local state can lag Stripe while an invoice is being delivered. Check Stripe
  // before opening a second recurring agreement, and resume an abandoned checkout.
  const [subscriptions, sessions] = await Promise.all([
    stripe.subscriptions.list({ customer: customerId, price: priceId, limit: 100 }),
    stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 }),
  ]);
  if (subscriptions.has_more || subscriptions.data.some(sub => !["incomplete_expired", "canceled"].includes(sub.status))) {
    throw new BillingRequestError(409, "You already have a Stripe subscription. Check your billing portal or refresh your access status.");
  }
  const open = sessions.data.find(item => item.mode === "subscription" && item.client_reference_id === user.id &&
    item.metadata?.priceId === priceId && item.cancel_url === `${appUrl}/app?checkout=cancelled` && item.url);
  if (open?.url) return { url: open.url, sessionId: open.id };

  // Authoritative server checkout creation (Price ID, amount, user ID NEVER taken from client)
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: "subscription",
    client_reference_id: user.id,
    line_items: [
      {
        price: priceId,
        quantity: 1,
      },
    ],
    metadata: {
      userId: user.id,
      priceId,
      environment: process.env.NODE_ENV || "development",
    },
    subscription_data: {
      metadata: {
        userId: user.id,
      },
    },
    payment_method_collection: "always",
    success_url: `${appUrl}/app?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl}/app?checkout=cancelled`,
  }, {
    // Cover concurrent requests that both listed sessions before either created one.
    idempotencyKey: requestKey("checkout", customerId, priceId, appUrl, Math.floor(Date.now() / 1800000)),
  });

  if (!session.url) {
    throw new Error("Stripe did not return a valid Checkout redirect URL.");
  }

  return {
    url: session.url,
    sessionId: session.id,
  };
}

/**
 * Creates a Stripe Customer Portal session for subscription and payment management.
 */
export async function createSubscriptionPortalSession(userId: string): Promise<{ url: string }> {
  if (!hasStripeSecretKey()) {
    throw new BillingRequestError(503, "The billing portal is unavailable. Ask your administrator to configure Stripe.");
  }
  const stripe = getStripeClient();
  const appUrl = getAppBaseUrl();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, stripeCustomerId: true },
  });

  if (!user || !user.stripeCustomerId) {
    throw new BillingRequestError(409, "No active Stripe billing profile found for this account.");
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${appUrl}/app`,
  });

  if (!portalSession.url) throw new Error("Missing Stripe billing portal URL.");
  return { url: portalSession.url };
}

function providerId(value?: string | { id: string } | null) {
  return typeof value === "string" ? value : value?.id;
}

// The application pins Acacia, but a webhook endpoint can send a newer API
// version. Match the subscription price on the actual line in either shape.
async function invoiceContext(invoice: Stripe.Invoice, tx: Prisma.TransactionClient) {
  const legacy = invoice as Stripe.Invoice & {
    subscription?: string | { id: string };
    subscription_details?: { metadata?: { userId?: string } };
  };
  const details = invoice.parent?.subscription_details;
  const subscriptionId = providerId(details?.subscription ?? legacy.subscription);
  if (!subscriptionId) return; // One-off invoices are unrelated to app access.
  const priceId = getStripePriceId();
  const line = invoice.lines?.data?.find(item => {
    const old = item as Stripe.InvoiceLineItem & {
      price?: { id: string };
      type?: string;
      proration?: boolean;
      subscription?: string;
    };
    const parent = item.parent?.subscription_item_details;
    if (item.parent && !parent) return false;
    if (old.type && old.type !== "subscription") return false;
    if (parent?.proration || old.proration || item.amount < 0) return false;
    const lineSubscription = parent?.subscription ?? old.subscription;
    return (!lineSubscription || lineSubscription === subscriptionId) &&
      providerId(item.pricing?.price_details?.price ?? old.price) === priceId;
  });
  if (!line) {
    if (invoice.lines?.has_more || !invoice.lines?.data?.length) throw new Error("Incomplete subscription invoice.");
    return;
  }
  const customerId = providerId(invoice.customer);
  if (!customerId || !invoice.id) throw new Error("Missing billing reference.");
  const user = await tx.user.findUnique({ where: { stripeCustomerId: customerId } });
  if (!user) throw new Error("Invoice customer mapping is pending.");
  const userId = details?.metadata?.userId ?? legacy.subscription_details?.metadata?.userId;
  const owner = await tx.user.findUnique({ where: { stripeSubscriptionId: subscriptionId }, select: { id: true } });
  const previous = await tx.subscriptionInvoice.findUnique({ where: { stripeInvoiceId: invoice.id } });
  if ((owner && owner.id !== user.id) || (userId && userId !== user.id) ||
      (previous && (previous.userId !== user.id || previous.stripeSubscriptionId !== subscriptionId))) {
    throw new Error("Conflicting subscription ownership.");
  }
  if (previous?.paidAt) return;
  return { user, customerId, subscriptionId, priceId, line };
}

/** Only a verified, settled invoice can advance the paid-through date. */
export async function syncInvoicePaid(invoice: Stripe.Invoice, tx: Prisma.TransactionClient = db): Promise<string | undefined> {
  if (tx === db) return db.$transaction(client => syncInvoicePaid(invoice, client));
  if (invoice.status !== "paid") throw new Error("Invoice is not settled.");
  const context = await invoiceContext(invoice, tx);
  if (!context) return;
  const { user, customerId, subscriptionId, priceId, line } = context;
  const { start, end } = line.period ?? {};
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end <= start) {
    throw new Error("Missing or invalid subscription invoice period.");
  }
  const periodStart = new Date(start * 1000);
  const paidThrough = new Date(end * 1000);

  // Authoritative restriction preservation: BANNED/SUSPENDED/REJECTED/REVOKED accounts are NEVER unbanned by payment
  const isRestricted = user.accessStatus === "BANNED" || user.accessStatus === "SUSPENDED" || user.accessStatus === "REJECTED";
  const newAccessStatus = isRestricted ? user.accessStatus : "ACTIVE";
  const newSubStatus = user.subscriptionStatus === "REVOKED" ? "REVOKED" : "ACTIVE";

  // Distinct invoices may arrive out of order. Keep the receipt, but never
  // roll the current subscription or its cancellation choice back a cycle.
  const historical = user.subscriptionExpiresAt && paidThrough < user.subscriptionExpiresAt;
  if (!historical) {
    await tx.user.update({
      where: { id: user.id },
      data: {
        accessStatus: newAccessStatus,
        subscriptionStatus: newSubStatus,
        subscriptionStartedAt: user.subscriptionStartedAt || periodStart,
        subscriptionExpiresAt: paidThrough,
        subscriptionPlan: "monthly",
        stripePriceId: priceId,
        stripeCurrentPeriodEnd: user.stripeSubscriptionId === subscriptionId &&
          user.stripeCurrentPeriodEnd && user.stripeCurrentPeriodEnd > paidThrough ? user.stripeCurrentPeriodEnd : paidThrough,
        ...(subscriptionId !== user.stripeSubscriptionId
          ? { stripeSubscriptionId: subscriptionId, stripeCancelAtPeriodEnd: false, stripeSubscriptionUpdatedAt: null }
          : {}),
      },
    });
  }

  const receipt = {
    status: "paid",
    amountPaidCents: invoice.amount_paid,
    amountDueCents: invoice.amount_due,
    currency: invoice.currency,
    hostedInvoiceUrl: invoice.hosted_invoice_url || null,
    invoicePdfUrl: invoice.invoice_pdf || null,
    periodStart,
    periodEnd: paidThrough,
    paidAt: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : new Date(),
    failureReason: null,
  };
  await tx.subscriptionInvoice.upsert({
    where: { stripeInvoiceId: invoice.id },
    update: receipt,
    create: {
      ...receipt,
      userId: user.id,
      stripeInvoiceId: invoice.id,
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId,
    },
  });

  // External effects are dispatched after the atomic event+invoice commit.
  const restricted = isRestricted || newSubStatus === "REVOKED" || user.accountStatus !== "ACTIVE";
  await tx.adminAuditLog.create({
    data: {
      actorId: "system_stripe_webhook",
      actorEmail: "billing@nexusaios.space",
      targetUserId: user.id,
      targetUserEmail: user.email,
      action: historical ? "STRIPE_HISTORICAL_PAYMENT" : restricted ? "STRIPE_RESTRICTED_PAYMENT" : "STRIPE_AUTOMATIC_PAYMENT_ACTIVATION",
      reason: historical ? "Older payment recorded. Current entitlement retained." :
        restricted ? "Payment recorded. Administrative restrictions retained." :
          "Payment recorded. External notification status is tracked on the webhook event.",
      result: "SUCCESS",
    },
  });
  return historical || restricted ? undefined : invoice.id;
}

/**
 * Handles failed invoice payments without falsely extending paid-through access.
 */
export async function syncInvoicePaymentFailed(invoice: Stripe.Invoice, tx: Prisma.TransactionClient = db): Promise<void> {
  if (tx === db) return db.$transaction(client => syncInvoicePaymentFailed(invoice, client));
  const context = await invoiceContext(invoice, tx);
  if (!context) return;
  const { user, customerId, subscriptionId } = context;
  const failure = {
    status: "failed",
    failureReason: invoice.last_finalization_error?.message || "Payment attempt was declined or failed",
    amountDueCents: invoice.amount_due,
    currency: invoice.currency,
    hostedInvoiceUrl: invoice.hosted_invoice_url || null,
    invoicePdfUrl: invoice.invoice_pdf || null,
  };
  await tx.subscriptionInvoice.upsert({
    where: { stripeInvoiceId: invoice.id },
    update: failure,
    create: {
      ...failure,
      userId: user.id,
      stripeInvoiceId: invoice.id,
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId,
      amountPaidCents: 0,
    },
  });

  // If already past previous paid-through date, set status to EXPIRED
  const now = new Date();
  if (user.subscriptionStatus !== "REVOKED" && user.subscriptionExpiresAt && user.subscriptionExpiresAt <= now) {
    await tx.user.update({
      where: { id: user.id },
      data: { subscriptionStatus: "EXPIRED" },
    });
  }
}

/**
 * Synchronizes canonical Stripe subscription state changes.
 */
export async function syncSubscriptionState(
  subscription: Stripe.Subscription,
  tx: Prisma.TransactionClient = db,
  created?: number
): Promise<void> {
  const customerId = providerId(subscription.customer);
  const priceId = getStripePriceId();
  const item = subscription.items?.data?.find(entry => entry.price?.id === priceId);
  if (!item || !customerId || !subscription.id) return;

  const user = await tx.user.findUnique({ where: { stripeCustomerId: customerId } });
  if (!user) throw new Error("Subscription customer mapping is pending.");
  if (subscription.metadata?.userId && subscription.metadata.userId !== user.id) {
    throw new Error("Conflicting subscription ownership.");
  }
  if (user.stripeSubscriptionId && subscription.id !== user.stripeSubscriptionId) return;

  const rawSub = subscription as Stripe.Subscription & { current_period_end?: number | null };
  const eventAt = created ? new Date(created * 1000) : undefined;
  if (eventAt && user.stripeSubscriptionUpdatedAt && eventAt < user.stripeSubscriptionUpdatedAt) return;
  const periodEndSeconds = item.current_period_end ?? rawSub.current_period_end;
  const periodEnd = periodEndSeconds ? new Date(periodEndSeconds * 1000) : undefined;
  if (periodEnd && user.stripeCurrentPeriodEnd && periodEnd < user.stripeCurrentPeriodEnd) return;

  // Stripe can advance a billing cycle before payment succeeds. This snapshot
  // tracks provider dates and cancellation only. It cannot grant or renew access.
  await tx.user.update({
    where: { id: user.id },
    data: {
      stripeSubscriptionId: subscription.id,
      stripePriceId: priceId,
      stripeCurrentPeriodEnd: periodEnd,
      stripeSubscriptionUpdatedAt: eventAt,
      stripeCancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    },
  });
}

async function applyEvent(tx: Prisma.TransactionClient, event: Stripe.Event) {
  switch (event.type) {
    // Checkout already saved the customer before creating a session. The
    // subscription and invoice events own the rest of the mapping, so a late
    // checkout.session.completed cannot replace a newer subscription.
    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      return syncInvoicePaid(invoice, tx);
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      await syncInvoicePaymentFailed(invoice, tx);
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      await syncSubscriptionState(subscription, tx, event.created);
      break;
    }

    default:
      // Other unhandled events are acknowledged safely
      break;
  }

}

type BillingEffects = (invoiceId: string) => Promise<void>;

async function dispatchBillingEffects(invoiceId: string) {
  const invoice = await db.subscriptionInvoice.findUniqueOrThrow({
    where: { stripeInvoiceId: invoiceId },
    include: { user: { select: {
      email: true, displayName: true, firebaseUid: true, accessStatus: true,
      accountStatus: true, subscriptionStatus: true, subscriptionExpiresAt: true,
    } } },
  });
  const { user } = invoice;
  if (user.accountStatus !== "ACTIVE" || evaluateSubscription(user).effectiveStatus !== "SUBSCRIPTION_ACTIVE" || !invoice.periodEnd) {
    throw new Error("Subscription changed before notification.");
  }
  if (process.env.NEXUS_CASE_DEMO === "1" || process.env.NEXUS_DESKTOP === "1") return;
  if ((process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) || process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const auth = adminAuth();
    const current = await auth.getUser(user.firebaseUid);
    await auth.setCustomUserClaims(user.firebaseUid, {
      ...current.customClaims,
      premium: true, subscriptionStatus: "ACTIVE", plan: "monthly",
      paidThrough: user.subscriptionExpiresAt?.toISOString(),
    });
  }
  if (process.env.RESEND_API_KEY?.trim()) {
    const { sendPremiumActivationEmail } = await import("../email/service.ts");
    const receipt = await sendPremiumActivationEmail({
      toEmail: user.email, recipientName: user.displayName,
      amountPaid: formatStripeAmount(invoice.amountPaidCents, invoice.currency),
      receiptUrl: invoice.hostedInvoiceUrl, expiresAt: invoice.periodEnd, invoiceId,
    });
    if (!receipt.success || !receipt.messageId) throw new Error("Receipt delivery unconfirmed.");
  }
}

/**
 * SQLite's unique event ID is the claim. A crash before commit rolls back the claim,
 * subscription, invoice and audit as one unit. No network call holds a database lock.
 * A replay after commit can resume PENDING_EFFECTS. DISPATCHING is ambiguous after a
 * crash, so never resubmit it automatically. Reconcile that state with the provider.
 */
export async function processStripeWebhookEvent(event: Stripe.Event, dispatch: BillingEffects = dispatchBillingEffects) {
  const claim = await db.$transaction(async tx => {
    const inserted = await tx.$executeRaw`INSERT INTO "StripeWebhookEvent" ("id", "type", "status")
      VALUES (${event.id}, ${event.type}, 'APPLYING') ON CONFLICT ("id") DO NOTHING`;
    if (!inserted) {
      const previous = await tx.stripeWebhookEvent.findUniqueOrThrow({ where: { id: event.id } });
      if (previous.type !== event.type) throw new Error("Mismatched billing event type.");
      if (previous.status !== "PENDING_EFFECTS") return { replay: true };
      const stored = JSON.parse(previous.payloadJson ?? "{}") as { invoiceId?: string };
      if (!stored.invoiceId) throw new Error("Missing billing notification reference.");
      return { replay: true, invoiceId: stored.invoiceId };
    }
    const invoiceId = await applyEvent(tx, event);
    await tx.stripeWebhookEvent.update({
      where: { id: event.id },
      data: {
        status: invoiceId ? "PENDING_EFFECTS" : "PROCESSED",
        payloadJson: JSON.stringify({ created: event.created, invoiceId }),
      },
    });
    return { replay: false, invoiceId };
  }, { maxWait: 10000, timeout: 10000 });

  if (claim.invoiceId) {
    const taken = await db.stripeWebhookEvent.updateMany({
      where: { id: event.id, status: "PENDING_EFFECTS" },
      data: { status: "DISPATCHING" },
    });
    if (taken.count === 1) {
      let status = "PROCESSED";
      try {
        await dispatch(claim.invoiceId);
      } catch {
        status = "REVIEW_REQUIRED";
        console.warn("[BILLING] External confirmation requires review.");
      }
      await db.stripeWebhookEvent.update({
        where: { id: event.id }, data: { status, processedAt: new Date() },
      });
    }
  }
  return claim.replay ? { received: true, alreadyProcessed: true, idempotent: true } : { received: true };
}
