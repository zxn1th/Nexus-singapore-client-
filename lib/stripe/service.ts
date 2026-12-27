import type Stripe from "stripe";
import { getStripeClient, getStripePriceId } from "./client.ts";
import { db } from "../auth/db.ts";
import { evaluateSubscription } from "../auth/subscription.ts";
import { adminAuth } from "../auth/admin.ts";
import type { Prisma } from "@prisma/client";

/**
 * Returns the canonical application base URL for redirects.
 */
export function getAppBaseUrl(): string {
  const envUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_ORIGIN;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

/**
 * Creates or retrieves a Stripe Customer mapped to a NEXUS User.
 */
export async function getOrCreateStripeCustomer(userId: string): Promise<string> {
  const stripe = getStripeClient();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, displayName: true, stripeCustomerId: true },
  });

  if (!user) {
    throw new Error(`NEXUS user ${userId} not found.`);
  }

  // If user already has a Stripe customer ID, verify it exists on Stripe
  if (user.stripeCustomerId) {
    try {
      const existing = await stripe.customers.retrieve(user.stripeCustomerId);
      if (!existing.deleted) {
        return existing.id;
      }
    } catch {
      // Customer not found on Stripe, create fresh one below
    }
  }

  // Create new Stripe Customer
  const customer = await stripe.customers.create({
    email: user.email,
    name: user.displayName || undefined,
    metadata: {
      userId: user.id,
      firebaseUid: user.id,
    },
  });

  // Persist mapping in database
  await db.user.update({
    where: { id: user.id },
    data: { stripeCustomerId: customer.id },
  });

  return customer.id;
}

/**
 * Creates a Stripe Checkout Session in subscription mode for the $29/month plan.
 */
export async function createSubscriptionCheckoutSession(userId: string): Promise<{
  url: string;
  sessionId: string;
  alreadySubscribed?: boolean;
}> {
  const stripe = getStripeClient();
  const priceId = getStripePriceId();
  const appUrl = getAppBaseUrl();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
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
  if (user.accessStatus === "BANNED" || user.accessStatus === "SUSPENDED" || user.accessStatus === "REJECTED") {
    throw new Error("This account is restricted by an administrator and cannot initiate subscription checkout.");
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
  const stripe = getStripeClient();
  const appUrl = getAppBaseUrl();

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, stripeCustomerId: true },
  });

  if (!user || !user.stripeCustomerId) {
    throw new Error("No active Stripe billing profile found for this account.");
  }

  const portalSession = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${appUrl}/app`,
  });

  return { url: portalSession.url };
}

/**
 * Synchronizes a paid invoice with the user's subscription and records an immutable invoice entry.
 */
export async function syncInvoicePaid(invoice: Stripe.Invoice, tx: Prisma.TransactionClient = db): Promise<string | undefined> {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const rawInvoice = invoice as unknown as { subscription?: string | { id: string } | null };
  const subscriptionId = typeof rawInvoice.subscription === "string" ? rawInvoice.subscription : rawInvoice.subscription?.id;

  if (!customerId) return;

  // Locate user by stripeCustomerId or stripeSubscriptionId
  const user = await tx.user.findFirst({
    where: {
      OR: [
        { stripeCustomerId: customerId },
        ...(subscriptionId ? [{ stripeSubscriptionId: subscriptionId }] : []),
      ],
    },
  });

  if (!user) {
    throw new Error("Invoice customer mapping is pending.");
  }

  if (!invoice.id) throw new Error("Paid invoice has no provider ID.");
  const recorded = await tx.subscriptionInvoice.findUnique({ where: { stripeInvoiceId: invoice.id } });
  if (recorded?.paidAt) return;

  // Compute paid-through date from verified Stripe period_end
  // Fall back to line item period_end or invoice period_end
  let periodEndSec = invoice.period_end;
  let periodStartSec = invoice.period_start;
  const firstLine = invoice.lines?.data?.[0];
  if (firstLine?.period?.end) {
    periodEndSec = firstLine.period.end;
  }
  if (firstLine?.period?.start) {
    periodStartSec = firstLine.period.start;
  }

  const paidThrough = periodEndSec ? new Date(periodEndSec * 1000) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const periodStart = periodStartSec ? new Date(periodStartSec * 1000) : new Date();

  // Authoritative restriction preservation: BANNED/SUSPENDED/REJECTED/REVOKED accounts are NEVER unbanned by payment
  const isRestricted = user.accessStatus === "BANNED" || user.accessStatus === "SUSPENDED" || user.accessStatus === "REJECTED";
  const newAccessStatus = isRestricted ? user.accessStatus : "ACTIVE";
  const newSubStatus = user.subscriptionStatus === "REVOKED" ? "REVOKED" : "ACTIVE";

  await tx.user.update({
    where: { id: user.id },
    data: {
      accessStatus: newAccessStatus,
      subscriptionStatus: newSubStatus,
      subscriptionStartedAt: user.subscriptionStartedAt || periodStart,
      subscriptionExpiresAt: paidThrough,
      subscriptionPlan: "monthly",
      stripeCurrentPeriodEnd: paidThrough,
      stripeCancelAtPeriodEnd: false,
      ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
      ...(customerId ? { stripeCustomerId: customerId } : {}),
    },
  });

  // Record durable invoice history
  if (invoice.id) {
    await tx.subscriptionInvoice.upsert({
      where: { stripeInvoiceId: invoice.id },
      update: {
        status: invoice.status || "paid",
        amountPaidCents: invoice.amount_paid || 0,
        amountDueCents: invoice.amount_due || 0,
        currency: invoice.currency || "usd",
        hostedInvoiceUrl: invoice.hosted_invoice_url || null,
        invoicePdfUrl: invoice.invoice_pdf || null,
        periodStart,
        periodEnd: paidThrough,
        paidAt: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : new Date(),
      },
      create: {
        userId: user.id,
        stripeInvoiceId: invoice.id,
        stripeSubscriptionId: subscriptionId || null,
        stripeCustomerId: customerId,
        amountPaidCents: invoice.amount_paid || 0,
        amountDueCents: invoice.amount_due || 0,
        currency: invoice.currency || "usd",
        status: invoice.status || "paid",
        hostedInvoiceUrl: invoice.hosted_invoice_url || null,
        invoicePdfUrl: invoice.invoice_pdf || null,
        periodStart,
        periodEnd: paidThrough,
        paidAt: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : new Date(),
      },
    });

    // External effects are dispatched after the atomic event+invoice commit.
    await tx.adminAuditLog.create({
      data: {
        actorId: "system_stripe_webhook",
        actorEmail: "billing@nexusaios.space",
        targetUserId: user.id,
        targetUserEmail: user.email,
        action: "STRIPE_AUTOMATIC_PAYMENT_ACTIVATION",
        reason: "Payment recorded. External notification status is tracked on the webhook event.",
        result: "SUCCESS",
      },
    });
    return isRestricted || newSubStatus === "REVOKED" ? undefined : invoice.id;
  }
}

/**
 * Handles failed invoice payments without falsely extending paid-through access.
 */
export async function syncInvoicePaymentFailed(invoice: Stripe.Invoice, tx: Prisma.TransactionClient = db): Promise<void> {
  const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  const rawInvoice = invoice as unknown as { subscription?: string | { id: string } | null };
  const subscriptionId = typeof rawInvoice.subscription === "string" ? rawInvoice.subscription : rawInvoice.subscription?.id;

  if (!customerId) return;

  const user = await tx.user.findFirst({
    where: {
      OR: [
        { stripeCustomerId: customerId },
        ...(subscriptionId ? [{ stripeSubscriptionId: subscriptionId }] : []),
      ],
    },
  });

  if (!user) throw new Error("Invoice customer mapping is pending.");

  // Record failed invoice for admin review
  if (invoice.id) {
    const previous = await tx.subscriptionInvoice.findUnique({ where: { stripeInvoiceId: invoice.id } });
    if (previous?.paidAt) return;
    const failureMsg = invoice.last_finalization_error?.message || "Payment attempt was declined or failed";
    await tx.subscriptionInvoice.upsert({
      where: { stripeInvoiceId: invoice.id },
      update: {
        status: "failed",
        failureReason: failureMsg,
        amountDueCents: invoice.amount_due || 0,
      },
      create: {
        userId: user.id,
        stripeInvoiceId: invoice.id,
        stripeSubscriptionId: subscriptionId || null,
        stripeCustomerId: customerId,
        amountPaidCents: 0,
        amountDueCents: invoice.amount_due || 0,
        currency: invoice.currency || "usd",
        status: "failed",
        failureReason: failureMsg,
        hostedInvoiceUrl: invoice.hosted_invoice_url || null,
        invoicePdfUrl: invoice.invoice_pdf || null,
      },
    });
  }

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
export async function syncSubscriptionState(subscription: Stripe.Subscription, tx: Prisma.TransactionClient = db): Promise<void> {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id;
  const subscriptionId = subscription.id;
  const userIdMetadata = subscription.metadata?.userId;

  const user = await tx.user.findFirst({
    where: {
      OR: [
        ...(userIdMetadata ? [{ id: userIdMetadata }] : []),
        ...(subscriptionId ? [{ stripeSubscriptionId: subscriptionId }] : []),
        ...(customerId ? [{ stripeCustomerId: customerId }] : []),
      ],
    },
  });

  if (!user) {
    throw new Error("Subscription customer mapping is pending.");
  }

  const rawSub = subscription as unknown as { current_period_end?: number | null };
  const periodEnd = rawSub.current_period_end
    ? new Date(rawSub.current_period_end * 1000)
    : user.subscriptionExpiresAt;

  const isRestricted = user.accessStatus === "BANNED" || user.accessStatus === "SUSPENDED" || user.accessStatus === "REJECTED";
  const now = new Date();

  let subStatus = user.subscriptionStatus;
  let accStatus = user.accessStatus;

  if (subscription.status === "active" || subscription.status === "trialing") {
    subStatus = user.subscriptionStatus === "REVOKED" ? "REVOKED" : "ACTIVE";
    if (!isRestricted) accStatus = "ACTIVE";
  } else if (subscription.status === "canceled") {
    // Preserve already-paid period; lock only when current period has elapsed
    if (periodEnd && periodEnd <= now) {
      subStatus = "EXPIRED";
    }
  } else if (subscription.status === "unpaid" || subscription.status === "incomplete_expired") {
    if (periodEnd && periodEnd <= now) {
      subStatus = "EXPIRED";
    }
  }

  await tx.user.update({
    where: { id: user.id },
    data: {
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId || user.stripeCustomerId,
      stripePriceId: subscription.items?.data?.[0]?.price?.id || null,
      stripeCurrentPeriodEnd: periodEnd,
      stripeCancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      subscriptionExpiresAt: periodEnd,
      subscriptionStatus: user.subscriptionStatus === "REVOKED" ? "REVOKED" : subStatus,
      accessStatus: accStatus,
    },
  });
}

async function applyEvent(tx: Prisma.TransactionClient, event: Stripe.Event) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription") {
        const userId = session.metadata?.userId || session.client_reference_id;
        const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
        const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;

        if (userId && (customerId || subscriptionId)) {
          await tx.user.update({
            where: { id: userId },
            data: {
              ...(customerId ? { stripeCustomerId: customerId } : {}),
              ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
            },
          });
        }
      }
      break;
    }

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
    case "customer.subscription.updated": {
      const subscription = event.data.object as Stripe.Subscription;
      await syncSubscriptionState(subscription, tx);
      break;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      await syncSubscriptionState(subscription, tx);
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
  if (user.accountStatus !== "ACTIVE" || !evaluateSubscription(user).isAllowed || !invoice.periodEnd) {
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
      amountPaid: "$" + (invoice.amountPaidCents / 100).toFixed(2) + " " + invoice.currency.toUpperCase(),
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
