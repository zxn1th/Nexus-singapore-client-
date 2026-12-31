import { sumStripeAmounts, type CurrencyTotals } from "../stripe/amounts.ts";
import type { Prisma } from "@prisma/client";
import { addDays } from "date-fns";
import { db } from "./db.ts";
import { calculateSubscriptionPeriod, evaluateSubscription, isUserConfiguredAdmin } from "./subscription.ts";
import { AuthFailure } from "./types.ts";
import { adminAuth } from "./admin.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { passwordProblem } from "./password-policy.ts";
import { isDesktopApp } from "./session-token.ts";
import { blocksProviderEmail } from "./reserved-identity.ts";

// These records are serialized for the admin console. Keep authentication material in the server-side auth path.
const adminUserOmit = { passwordHash: true, sessionsValidAfter: true } as const satisfies Prisma.UserOmit;

export interface AdminUserListItem {
  id: string;
  firebaseUid: string;
  email: string;
  displayName: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  accessStatus: string;
  subscriptionStatus: string;
  subscriptionStartedAt: string | null;
  subscriptionExpiresAt: string | null;
  subscriptionPlan: string | null;
  isAdmin: boolean;
  accessReason: string | null;
  daysRemaining: number | null;
  isSubscriptionValid: boolean;
  lockReason: string | null;
  effectiveStatus: string;
  trialStatus: string;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  trialSecondsRemaining: number | null;
  trialGrantedBy: string | null;
  trialReason: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
  stripeCurrentPeriodEnd?: string | null;
  totalPaidCents?: number;
  paidByCurrency?: CurrencyTotals;
}

export interface AdminOverviewStats {
  totalUsers: number;
  pendingApprovals: number;
  activeSubscriptions: number;
  expiringSoon: number;
  expiredSubscriptions: number;
  restrictedUsers: number;
  activeTrials: number;
  expiredTrials: number;
  totalRevenueCents?: number;
  revenueByCurrency?: CurrencyTotals;
  totalPaidInvoicesCount?: number;
  stripePayingUsersCount?: number;
}

/**
 * Ensures the requesting user has server-verified administrator access.
 * Bootstraps admin role in DB if matching NEXUS_ADMIN_UID.
 */
export async function requireAdminUser(userId?: string): Promise<{
  id: string;
  email: string;
  firebaseUid: string;
  isAdmin: boolean;
}> {
  let resolvedId = userId;
  if (!resolvedId) {
    const { getCurrentUser } = await import("./server.ts");
    const current = await getCurrentUser();
    if (!current) {
      throw new AuthFailure(401, "Authentication required.");
    }
    resolvedId = current.id;
  }

  const user = await db.user.findUnique({
    where: { id: resolvedId },
    select: { id: true, email: true, firebaseUid: true, isAdmin: true, accountStatus: true, accessStatus: true },
  });

  if (!user) {
    throw new AuthFailure(401, "User record not found.");
  }

  if (user.accountStatus !== "ACTIVE" || ["SUSPENDED", "BANNED", "REJECTED"].includes(user.accessStatus)) {
    throw new AuthFailure(403, "Administrator access is restricted for this account.");
  }
  const isConfigured = isUserConfiguredAdmin(user);

  if (!user.isAdmin && isConfigured) {
    // Bootstrap admin privilege into DB record
    await db.user.update({
      where: { id: user.id },
      data: { isAdmin: true },
    });
    user.isAdmin = true;

    // Log admin bootstrap event
    await logAdminAudit({
      actorId: user.id,
      actorEmail: user.email,
      targetUserId: user.id,
      targetUserEmail: user.email,
      action: "BOOTSTRAP_ADMIN",
      reason: "Initial administrator privilege bootstrapped from server environment.",
      newState: JSON.stringify({ isAdmin: true }),
    });
  }

  if (!user.isAdmin && !isConfigured) {
    throw new AuthFailure(403, "Access denied. Administrator privileges required.");
  }

  return { id: user.id, email: user.email, firebaseUid: user.firebaseUid, isAdmin: user.isAdmin };
}

export type AdminActor = string | { id?: string; userId?: string; email?: string | null };

export function resolveActor(actor: AdminActor): { id: string; email: string | null } {
  if (typeof actor === "string") {
    return { id: actor, email: null };
  }
  return { id: actor.id || actor.userId || "admin", email: actor.email || null };
}

/**
 * Creates an immutable administrative audit log record.
 */
export async function logAdminAudit(params: {
  actorId: string;
  actorEmail?: string | null;
  targetUserId: string;
  targetUserEmail?: string | null;
  action: string;
  previousState?: string | null;
  newState?: string | null;
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  result?: "SUCCESS" | "FAILURE";
  errorMessage?: string | null;
}) {
  try {
    return await db.adminAuditLog.create({
      data: {
        actorId: params.actorId,
        actorEmail: params.actorEmail || null,
        targetUserId: params.targetUserId,
        targetUserEmail: params.targetUserEmail || null,
        action: params.action,
        previousState: params.previousState || null,
        newState: params.newState || null,
        reason: params.reason ? params.reason.slice(0, 500) : null,
        ipAddress: params.ipAddress || null,
        userAgent: params.userAgent || null,
        result: params.result || "SUCCESS",
        errorMessage: params.errorMessage || null,
      },
    });
  } catch (err: unknown) {
    console.error("[AUDIT LOG ERROR] Failed to record admin audit log:", err);
    return null;
  }
}

/**
 * Retrieves aggregate overview metrics for the admin dashboard.
 */
export async function getAdminOverview(): Promise<AdminOverviewStats> {
  const now = new Date();
  const soonThreshold = addDays(now, 7);

  const totalUsers = await db.user.count();
  const pendingApprovals = await db.user.count({
    where: { accessStatus: "PENDING_APPROVAL" },
  });

  const activeSubscriptions = await db.user.count({
    where: {
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: { gt: now },
    },
  });

  const expiringSoon = await db.user.count({
    where: {
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionExpiresAt: {
        gt: now,
        lte: soonThreshold,
      },
    },
  });

  const expiredSubscriptions = await db.user.count({
    where: {
      OR: [
        { subscriptionStatus: "EXPIRED" },
        {
          subscriptionStatus: "ACTIVE",
          subscriptionExpiresAt: { lte: now },
        },
      ],
    },
  });

  const restrictedUsers = await db.user.count({
    where: {
      accessStatus: { in: ["SUSPENDED", "BANNED", "REJECTED"] },
    },
  });

  const activeTrials = await db.user.count({
    where: {
      trialEndsAt: { gt: now },
      subscriptionStatus: { not: "ACTIVE" },
      accessStatus: { notIn: ["BANNED", "SUSPENDED", "REJECTED"] },
    },
  });

  const expiredTrials = await db.user.count({
    where: {
      trialEndsAt: { lte: now },
      subscriptionStatus: { not: "ACTIVE" },
    },
  });

  const [totalRevenueAgg, totalPaidInvoicesCount, stripePayingUsersCount] = await Promise.all([
    db.subscriptionInvoice.groupBy({
      by: ["currency"],
      where: { status: "paid" },
      _sum: { amountPaidCents: true },
    }),
    db.subscriptionInvoice.count({
      where: { status: "paid" },
    }),
    db.user.count({
      where: {
        stripeSubscriptionId: { not: null },
        subscriptionStatus: "ACTIVE",
        accessStatus: "ACTIVE",
        subscriptionExpiresAt: { gt: now },
      },
    }),
  ]);

  const revenueByCurrency = sumStripeAmounts(totalRevenueAgg.map(row => ({
    currency: row.currency, amountPaidCents: row._sum.amountPaidCents ?? 0,
  })));

  return {
    totalUsers,
    pendingApprovals,
    activeSubscriptions,
    expiringSoon,
    expiredSubscriptions,
    restrictedUsers,
    activeTrials,
    expiredTrials,
    totalRevenueCents: revenueByCurrency.USD ?? 0,
    revenueByCurrency,
    totalPaidInvoicesCount,
    stripePayingUsersCount,
  };
}

/**
 * Lists users with server-side pagination, searching, and status filtering.
 */
export async function listUsersForAdmin(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  sortBy?: "createdAt" | "subscriptionExpiresAt" | "email" | "accessStatus";
  sortOrder?: "asc" | "desc";
}): Promise<{
  users: AdminUserListItem[];
  total: number;
  page: number;
  totalPages: number;
}> {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 20));
  const skip = (page - 1) * limit;

  const now = new Date();
  const soonThreshold = addDays(now, 7);

  const where: Prisma.UserWhereInput = {};

  if (params.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { email: { contains: q } },
      { displayName: { contains: q } },
      { id: { contains: q } },
      { firebaseUid: { contains: q } },
    ];
  }

  if (params.status && params.status !== "ALL") {
    switch (params.status) {
      case "PENDING_APPROVAL":
        where.accessStatus = "PENDING_APPROVAL";
        break;
      case "ACTIVE":
      case "SUBSCRIPTION_ACTIVE":
        where.accessStatus = "ACTIVE";
        where.subscriptionStatus = "ACTIVE";
        where.subscriptionExpiresAt = { gt: now };
        break;
      case "EXPIRING_SOON":
        where.accessStatus = "ACTIVE";
        where.subscriptionStatus = "ACTIVE";
        where.subscriptionExpiresAt = { gt: now, lte: soonThreshold };
        break;
      case "EXPIRED":
        where.OR = [
          { subscriptionStatus: "EXPIRED" },
          { subscriptionExpiresAt: { lte: now } },
        ];
        break;
      case "TRIAL_ACTIVE":
        where.trialEndsAt = { gt: now };
        where.subscriptionStatus = { not: "ACTIVE" };
        where.accessStatus = { notIn: ["BANNED", "SUSPENDED", "REJECTED"] };
        break;
      case "TRIAL_EXPIRED":
        where.trialEndsAt = { lte: now };
        where.subscriptionStatus = { not: "ACTIVE" };
        break;
      case "REJECTED":
        where.accessStatus = "REJECTED";
        break;
      case "SUSPENDED":
        where.accessStatus = "SUSPENDED";
        break;
      case "BANNED":
        where.accessStatus = "BANNED";
        break;
      case "REVOKED":
        where.subscriptionStatus = "REVOKED";
        break;
    }
  }

  const sortBy = params.sortBy || "createdAt";
  const sortOrder = params.sortOrder || "desc";

  const [total, rawUsers] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      select: {
        id: true,
        firebaseUid: true,
        email: true,
        displayName: true,
        createdAt: true,
        lastLoginAt: true,
        accessStatus: true,
        subscriptionStatus: true,
        subscriptionStartedAt: true,
        subscriptionExpiresAt: true,
        subscriptionPlan: true,
        isAdmin: true,
        accessReason: true,
        trialStartedAt: true,
        trialEndsAt: true,
        trialGrantedBy: true,
        trialReason: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        stripeCancelAtPeriodEnd: true,
        stripeCurrentPeriodEnd: true,
        stripeInvoices: {
          where: { status: "paid" },
          select: { amountPaidCents: true, currency: true },
        },
      },
    }),
  ]);

  const users: AdminUserListItem[] = rawUsers.map((u) => {
    const evaluation = evaluateSubscription(u);
    const paidByCurrency = sumStripeAmounts(u.stripeInvoices);
    return {
      id: u.id,
      firebaseUid: u.firebaseUid,
      email: u.email,
      displayName: u.displayName,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      accessStatus: u.accessStatus,
      subscriptionStatus: u.subscriptionStatus,
      subscriptionStartedAt: u.subscriptionStartedAt ? u.subscriptionStartedAt.toISOString() : null,
      subscriptionExpiresAt: u.subscriptionExpiresAt ? u.subscriptionExpiresAt.toISOString() : null,
      subscriptionPlan: u.subscriptionPlan,
      isAdmin: u.isAdmin,
      accessReason: u.accessReason,
      daysRemaining: evaluation.daysRemaining,
      isSubscriptionValid: evaluation.isAllowed,
      lockReason: evaluation.lockReason,
      effectiveStatus: evaluation.effectiveStatus,
      trialStatus: evaluation.trialStatus,
      trialStartedAt: u.trialStartedAt ? u.trialStartedAt.toISOString() : null,
      trialEndsAt: u.trialEndsAt ? u.trialEndsAt.toISOString() : null,
      trialSecondsRemaining: evaluation.trialSecondsRemaining,
      trialGrantedBy: u.trialGrantedBy,
      trialReason: u.trialReason,
      stripeCustomerId: u.stripeCustomerId,
      stripeSubscriptionId: u.stripeSubscriptionId,
      stripeCancelAtPeriodEnd: u.stripeCancelAtPeriodEnd,
      stripeCurrentPeriodEnd: u.stripeCurrentPeriodEnd ? u.stripeCurrentPeriodEnd.toISOString() : null,
      totalPaidCents: paidByCurrency.USD ?? 0,
      paidByCurrency,
    };
  });

  return {
    users,
    total,
    page,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Lists all Stripe subscription invoices across all accounts with pagination and filtering.
 */
export async function listAllInvoicesForAdmin(params?: {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
}) {
  const page = Math.max(1, params?.page || 1);
  const pageSize = Math.min(100, Math.max(1, params?.pageSize || 25));
  const skip = (page - 1) * pageSize;

  const where: Prisma.SubscriptionInvoiceWhereInput = {};
  if (params?.status && params.status !== "ALL") {
    where.status = params.status;
  }
  if (params?.search && params.search.trim()) {
    const q = params.search.trim();
    where.OR = [
      { stripeInvoiceId: { contains: q } },
      { stripeCustomerId: { contains: q } },
      { stripeSubscriptionId: { contains: q } },
      { user: { email: { contains: q } } },
      { user: { displayName: { contains: q } } },
      { user: { username: { contains: q } } },
    ];
  }

  const [total, rawInvoices] = await Promise.all([
    db.subscriptionInvoice.count({ where }),
    db.subscriptionInvoice.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            displayName: true,
            username: true,
            accessStatus: true,
            subscriptionStatus: true,
            subscriptionExpiresAt: true,
          },
        },
      },
    }),
  ]);

  const invoices = rawInvoices.map((inv) => ({
    id: inv.id,
    stripeInvoiceId: inv.stripeInvoiceId,
    stripeSubscriptionId: inv.stripeSubscriptionId,
    stripeCustomerId: inv.stripeCustomerId,
    amountPaidCents: inv.amountPaidCents,
    amountDueCents: inv.amountDueCents,
    currency: inv.currency,
    status: inv.status,
    hostedInvoiceUrl: inv.hostedInvoiceUrl,
    invoicePdfUrl: inv.invoicePdfUrl,
    periodStart: inv.periodStart ? inv.periodStart.toISOString() : null,
    periodEnd: inv.periodEnd ? inv.periodEnd.toISOString() : null,
    paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
    failureReason: inv.failureReason,
    createdAt: inv.createdAt.toISOString(),
    user: inv.user
      ? {
          ...inv.user,
          subscriptionExpiresAt: inv.user.subscriptionExpiresAt ? inv.user.subscriptionExpiresAt.toISOString() : null,
        }
      : null,
  }));

  return {
    invoices,
    total,
    page,
    totalPages: Math.ceil(total / pageSize) || 1,
  };
}

/**
 * Fetches single user details with prior audit timeline and metadata.
 */
export async function getUserDetailForAdmin(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    omit: adminUserOmit,
    include: {
      settings: true,
      ownedWorkspaces: { select: { id: true, name: true, type: true, status: true } },
      stripeInvoices: { orderBy: { createdAt: "desc" }, take: 25 },
    },
  });

  if (!user) throw new AuthFailure(404, "User not found.");

  const auditHistory = await db.adminAuditLog.findMany({
    where: { targetUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const evaluation = evaluateSubscription(user);

  let firebaseUser: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    displayName: string | null;
    disabled: boolean;
    creationTime?: string;
    lastSignInTime?: string;
    providers: string[];
  } | null = null;

  try {
    const auth = adminAuth();
    if (user.firebaseUid) {
      const fb = await auth.getUser(user.firebaseUid).catch(() => null);
      if (fb) {
        firebaseUser = {
          uid: fb.uid,
          email: fb.email || null,
          emailVerified: fb.emailVerified,
          displayName: fb.displayName || null,
          disabled: fb.disabled,
          creationTime: fb.metadata.creationTime,
          lastSignInTime: fb.metadata.lastSignInTime,
          providers: fb.providerData.map((p) => p.providerId),
        };
      }
    }
  } catch {
    // Non-fatal if Firebase Auth is in emulator or offline
  }

  return {
    user: {
      ...user,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      subscriptionStartedAt: user.subscriptionStartedAt ? user.subscriptionStartedAt.toISOString() : null,
      subscriptionExpiresAt: user.subscriptionExpiresAt ? user.subscriptionExpiresAt.toISOString() : null,
      approvedAt: user.approvedAt ? user.approvedAt.toISOString() : null,
      lastAccessChangeAt: user.lastAccessChangeAt ? user.lastAccessChangeAt.toISOString() : null,
      trialStartedAt: user.trialStartedAt ? user.trialStartedAt.toISOString() : null,
      trialEndsAt: user.trialEndsAt ? user.trialEndsAt.toISOString() : null,
      trialGrantedBy: user.trialGrantedBy,
      trialReason: user.trialReason,
      stripeCurrentPeriodEnd: user.stripeCurrentPeriodEnd ? user.stripeCurrentPeriodEnd.toISOString() : null,
      stripeInvoices: (user.stripeInvoices || []).map((inv) => ({
        id: inv.id,
        stripeInvoiceId: inv.stripeInvoiceId,
        stripeSubscriptionId: inv.stripeSubscriptionId,
        stripeCustomerId: inv.stripeCustomerId,
        amountPaidCents: inv.amountPaidCents,
        amountDueCents: inv.amountDueCents,
        currency: inv.currency,
        status: inv.status,
        hostedInvoiceUrl: inv.hostedInvoiceUrl,
        invoicePdfUrl: inv.invoicePdfUrl,
        periodStart: inv.periodStart ? inv.periodStart.toISOString() : null,
        periodEnd: inv.periodEnd ? inv.periodEnd.toISOString() : null,
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        failureReason: inv.failureReason,
        createdAt: inv.createdAt.toISOString(),
      })),
    },
    evaluation,
    firebaseUser,
    auditHistory: auditHistory.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
    auditLogs: auditHistory.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

function accessPeriod(
  target: { subscriptionStartedAt: Date | null; subscriptionExpiresAt: Date | null },
  months = 1,
  customExpiry?: Date
) {
  if (customExpiry) {
    if (!Number.isFinite(customExpiry.getTime()) || customExpiry.getTime() <= Date.now()) {
      throw new AuthFailure(400, "Pick a future expiration date.");
    }
    return { startAt: target.subscriptionStartedAt || new Date(), expiresAt: customExpiry };
  }
  if (!Number.isSafeInteger(months) || months <= 0) throw new AuthFailure(400, "Enter a positive number of whole months.");
  const period = calculateSubscriptionPeriod(target.subscriptionExpiresAt, months);
  if (!Number.isFinite(period.expiresAt.getTime())) throw new AuthFailure(400, "Subscription end date is out of range.");
  return period;
}

/**
 * Approve & activate 1 month subscription after manual outside payment verification.
 */
export async function approveAndActivateUser(
  actor: AdminActor,
  targetUserId: string,
  options?: { reason?: string; note?: string; months?: number; customExpiry?: Date }
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const period = accessPeriod(target, options?.months, options?.customExpiry);
  const now = new Date();

  const previousState = JSON.stringify({
    accessStatus: target.accessStatus,
    subscriptionStatus: target.subscriptionStatus,
    subscriptionExpiresAt: target.subscriptionExpiresAt,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionStartedAt: period.startAt,
      subscriptionExpiresAt: period.expiresAt,
      subscriptionPlan: "monthly",
      approvedAt: now,
      approvedBy: actorObj.id,
      lastAccessChangeAt: now,
      lastAccessChangedBy: actorObj.id,
      accessReason: options?.note || options?.reason || target.accessReason || "Manual payment verified and approved by admin.",
    },
  });

  const newState = JSON.stringify({
    accessStatus: updated.accessStatus,
    subscriptionStatus: updated.subscriptionStatus,
    subscriptionExpiresAt: updated.subscriptionExpiresAt,
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "APPROVE_AND_ACTIVATE",
    previousState,
    newState,
    reason: options?.note || options?.reason || "Monthly subscription manual payment approved and activated.",
  });

  return updated;
}

/**
 * Reject an access request.
 */
export async function rejectUser(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Access request rejected by admin.";

  const previousState = JSON.stringify({
    accessStatus: target.accessStatus,
    subscriptionStatus: target.subscriptionStatus,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "REJECTED",
      subscriptionStatus: "INACTIVE",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "REJECT",
    previousState,
    newState: JSON.stringify({ accessStatus: "REJECTED", subscriptionStatus: "INACTIVE" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Renew / extend monthly subscription.
 */
export async function renewUserSubscription(
  actor: AdminActor,
  targetUserId: string,
  options?: number | { months?: number; customExpiry?: Date; reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const months = typeof options === "number" ? options : options?.months ?? 1;
  const customExpiry = typeof options === "object" ? options?.customExpiry : undefined;
  const reasonStr = typeof options === "object" ? options?.note || options?.reason : undefined;

  const period = accessPeriod(target, months, customExpiry);
  const now = new Date();

  const previousState = JSON.stringify({
    accessStatus: target.accessStatus,
    subscriptionStatus: target.subscriptionStatus,
    subscriptionExpiresAt: target.subscriptionExpiresAt,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "ACTIVE",
      subscriptionStatus: "ACTIVE",
      subscriptionStartedAt: target.subscriptionStartedAt ?? period.startAt,
      subscriptionExpiresAt: period.expiresAt,
      lastAccessChangeAt: now,
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr || target.accessReason,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "RENEW_SUBSCRIPTION",
    previousState,
    newState: JSON.stringify({
      accessStatus: updated.accessStatus,
      subscriptionStatus: updated.subscriptionStatus,
      subscriptionExpiresAt: updated.subscriptionExpiresAt,
    }),
    reason: reasonStr || (customExpiry ? `Subscription expires ${customExpiry.toISOString()}.` : `Subscription extended by ${months} month(s).`),
  });

  return updated;
}

/**
 * Revoke subscription access immediately.
 */
export async function revokeUserSubscription(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  if (actorObj.id === targetUserId) {
    throw new AuthFailure(403, "Action denied: Administrators cannot modify your own administrative access.");
  }
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Subscription revoked by administrator.";

  const previousState = JSON.stringify({
    accessStatus: target.accessStatus,
    subscriptionStatus: target.subscriptionStatus,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      subscriptionStatus: "REVOKED",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "REVOKE_SUBSCRIPTION",
    previousState,
    newState: JSON.stringify({ subscriptionStatus: "REVOKED" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Suspend an account.
 * Safeguard: cannot suspend oneself.
 */
export async function suspendUser(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  if (actorObj.id === targetUserId) {
    throw new AuthFailure(403, "Action denied: Administrators cannot suspend their own account.");
  }

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Account suspended by administrator.";

  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const previousState = JSON.stringify({ accessStatus: target.accessStatus });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "SUSPENDED",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "SUSPEND",
    previousState,
    newState: JSON.stringify({ accessStatus: "SUSPENDED" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Unsuspend an account.
 */
export async function unsuspendUser(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Account unsuspended.";

  const previousState = JSON.stringify({ accessStatus: target.accessStatus });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "ACTIVE",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr || target.accessReason,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "UNSUSPEND",
    previousState,
    newState: JSON.stringify({ accessStatus: "ACTIVE" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Ban an account.
 * Safeguard: cannot ban oneself.
 */
export async function banUser(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  if (actorObj.id === targetUserId) {
    throw new AuthFailure(403, "Action denied: Administrators cannot ban their own account.");
  }

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Account banned by administrator.";

  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const previousState = JSON.stringify({
    accessStatus: target.accessStatus,
    subscriptionStatus: target.subscriptionStatus,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "BANNED",
      subscriptionStatus: "REVOKED",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "BAN",
    previousState,
    newState: JSON.stringify({ accessStatus: "BANNED", subscriptionStatus: "REVOKED" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Unban an account. Restores to PENDING_APPROVAL.
 */
export async function unbanUser(
  actor: AdminActor,
  targetUserId: string,
  options?: string | { reason?: string; note?: string }
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const reasonStr = typeof options === "string" ? options : options?.reason || options?.note || "Ban lifted. Account pending verification.";

  const previousState = JSON.stringify({ accessStatus: target.accessStatus });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessStatus: "PENDING_APPROVAL",
      subscriptionStatus: "INACTIVE",
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
      accessReason: reasonStr,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "UNBAN",
    previousState,
    newState: JSON.stringify({ accessStatus: "PENDING_APPROVAL", subscriptionStatus: "INACTIVE" }),
    reason: reasonStr,
  });

  return updated;
}

/**
 * Update internal admin note for a user.
 */
export async function updateUserNote(
  actor: AdminActor,
  targetUserId: string,
  note: string
) {
  const actorObj = resolveActor(actor);
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      accessReason: note,
      lastAccessChangeAt: new Date(),
      lastAccessChangedBy: actorObj.id,
    },
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: "UPDATE_NOTE",
    reason: `Admin note updated: "${note.slice(0, 80)}..."`,
  });

  return updated;
}

/**
 * Admin action to grant or extend a free trial for customer service.
 * Enforces server-side authorization, valid target, bounds (1 to 168 hours), reason, and audit log.
 */
export async function grantOrExtendTrial(
  actor: AdminActor,
  targetUserId: string,
  options: { hours?: number; reason: string }
) {
  const actorObj = resolveActor(actor);
  if (!options.reason || !options.reason.trim()) {
    throw new AuthFailure(400, "A reason is required to grant or extend a trial.");
  }
  const target = await db.user.findUnique({ where: { id: targetUserId } });
  if (!target) throw new AuthFailure(404, "Target user not found.");

  if (target.accessStatus === "BANNED" || target.accessStatus === "SUSPENDED") {
    throw new AuthFailure(400, `Cannot extend trial for an account with status ${target.accessStatus}. Unsuspend or unban the account first.`);
  }

  if (options.hours !== undefined && (options.hours < 1 || options.hours > 168 || isNaN(options.hours))) {
    throw new AuthFailure(400, "Trial duration must be bounded between 1 and 168 hours.");
  }
  const hours = Math.round(options.hours || 72);
  const now = new Date();
  const baseDate = target.trialEndsAt && target.trialEndsAt.getTime() > now.getTime()
    ? new Date(target.trialEndsAt)
    : now;
  const newEndsAt = new Date(baseDate.getTime() + hours * 3600 * 1000);
  const newStartedAt = target.trialStartedAt || now;

  const previousState = JSON.stringify({
    trialStartedAt: target.trialStartedAt,
    trialEndsAt: target.trialEndsAt,
    trialGrantedBy: target.trialGrantedBy,
    trialReason: target.trialReason,
  });

  const updated = await db.user.update({
    where: { id: targetUserId },
    omit: adminUserOmit,
    data: {
      trialStartedAt: newStartedAt,
      trialEndsAt: newEndsAt,
      trialGrantedBy: actorObj.id,
      trialReason: options.reason.trim(),
      lastAccessChangeAt: now,
      lastAccessChangedBy: actorObj.id,
    },
  });

  const newState = JSON.stringify({
    trialStartedAt: updated.trialStartedAt,
    trialEndsAt: updated.trialEndsAt,
    trialGrantedBy: updated.trialGrantedBy,
    trialReason: updated.trialReason,
  });

  await logAdminAudit({
    actorId: actorObj.id,
    actorEmail: actorObj.email,
    targetUserId: target.id,
    targetUserEmail: target.email,
    action: target.trialStartedAt ? "EXTEND_TRIAL" : "GRANT_TRIAL",
    previousState,
    newState,
    reason: options.reason.trim(),
  });

  return updated;
}

/**
 * Fetch recent audit logs with server pagination.
 */
export async function listAuditLogs(params?: { targetUserId?: string; page?: number; limit?: number; pageSize?: number }) {
  const page = Math.max(1, params?.page || 1);
  const limit = Math.min(100, Math.max(1, params?.pageSize || params?.limit || 30));
  const skip = (page - 1) * limit;
  const where = params?.targetUserId ? { targetUserId: params.targetUserId } : undefined;

  const [total, logs] = await Promise.all([
    db.adminAuditLog.count({ where }),
    db.adminAuditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    logs: logs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
    total,
    page,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Synchronizes users from Firebase Auth into local database User records.
 */
export async function syncFirebaseUsers(): Promise<{
  importedCount: number;
  updatedCount: number;
  totalFirebaseUsers: number;
  hasServiceAccount: boolean;
  error?: string;
}> {
  const hasSa = Boolean(
    (process.env.FIREBASE_CLIENT_EMAIL?.trim() && process.env.FIREBASE_PRIVATE_KEY?.trim()) ||
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH
  );

  if (isDesktopApp()) throw new AuthFailure(403, "Online imports are disabled on desktop.");
  if (!hasSa) {
    return {
      importedCount: 0,
      updatedCount: 0,
      totalFirebaseUsers: 0,
      hasServiceAccount: false,
      error: "Firebase Service Account is not configured in .env (FIREBASE_CLIENT_EMAIL & FIREBASE_PRIVATE_KEY). Server-to-Firebase directory sync requires a service account key.",
    };
  }

  try {
    const auth = adminAuth();
    const listResult = await auth.listUsers(1000);
    const firebaseUsers = listResult.users;
    let importedCount = 0;
    let updatedCount = 0;

    for (const fbUser of firebaseUsers) {
      if (!fbUser.email) continue;

      const existing = await db.user.findUnique({ where: { firebaseUid: fbUser.uid } });

      if (!existing) {
        // The Owner's email is reserved: never imported unless Firebase has verified the inbox.
        if (blocksProviderEmail({ newEmail: fbUser.email, verified: fbUser.emailVerified === true })) continue;
        if (!fbUser.emailVerified || await db.user.findUnique({ where: { email: fbUser.email }, select: { id: true } })) continue;
        await db.user.create({
          data: {
            firebaseUid: fbUser.uid,
            email: fbUser.email,
            displayName: fbUser.displayName || null,
            accessStatus: "PENDING_APPROVAL",
            subscriptionStatus: "INACTIVE",
            accountStatus: fbUser.disabled ? "SUSPENDED" : "ACTIVE",
            settings: { create: {} },
          },
        });
        importedCount++;
      } else {
        if (!existing.displayName && fbUser.displayName) {
          await db.user.update({
            where: { id: existing.id },
            data: {
              displayName: fbUser.displayName,
            },
          });
          updatedCount++;
        }
      }
    }

    return {
      importedCount,
      updatedCount,
      totalFirebaseUsers: firebaseUsers.length,
      hasServiceAccount: true,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn("[FIREBASE SYNC WARNING]:", error);
    return {
      importedCount: 0,
      updatedCount: 0,
      totalFirebaseUsers: 0,
      hasServiceAccount: true,
      error: msg,
    };
  }
}

/**
 * Changes administrator password with audit logging and optional Firebase sync.
 */
export async function changeAdminPassword(
  adminId: string,
  params: { currentPassword?: string; newPassword: string }
): Promise<{ success: boolean; message: string }> {
  const problem = passwordProblem(params.newPassword, "New password");
  if (problem) throw new AuthFailure(400, problem);

  const user = await db.user.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      email: true,
      firebaseUid: true,
      username: true,
      passwordHash: true,
      isAdmin: true,
    },
  });

  if (!user) {
    throw new AuthFailure(404, "Admin user record not found.");
  }

  // An account that already has a password must prove it. Leaving the field out is not a way round:
  // otherwise anyone holding a signed-in session could set a new password without knowing the old one.
  if (!user.passwordHash) {
    throw new AuthFailure(403, "Change your password with the account provider you use to sign in.");
  }
  if (user.passwordHash) {
    const isCurrentValid = typeof params.currentPassword === "string" && params.currentPassword.length > 0
      && verifyPassword(params.currentPassword, user.passwordHash as string);
    if (!isCurrentValid) {
      throw new AuthFailure(403, "Current password is incorrect.");
    }
  }

  const newHash = hashPassword(params.newPassword);

  // sessionsValidAfter: every NEXUS-signed session issued before now stops working (see getCurrentUser).
  const changed = await db.user.updateMany({
    where: { id: user.id, passwordHash: user.passwordHash },
    data: { passwordHash: newHash, sessionsValidAfter: new Date() },
  });
  if (changed.count !== 1) throw new AuthFailure(409, "The password has already changed. Sign in again.");

  // Keep the online (Firebase) account in sync on the hosted site. Never from the desktop app: there
  // the account and its password live on this computer only and must not be sent anywhere.
  if (!isDesktopApp()) {
    try {
      const auth = adminAuth();
      if (user.firebaseUid) {
        await auth.updateUser(user.firebaseUid, { password: params.newPassword }).catch(() => null);
      }
    } catch {
      // Non-fatal if Firebase Auth is in emulator mode or unreachable
    }
  }

  await logAdminAudit({
    actorId: user.id,
    actorEmail: user.email,
    targetUserId: user.id,
    targetUserEmail: user.email,
    action: "CHANGE_ADMIN_PASSWORD",
    reason: "Admin updated security credentials.",
    newState: JSON.stringify({ passwordUpdated: true }),
  });

  return { success: true, message: "Admin password successfully updated." };
}

/**
 * Permanently deletes a user account with cascading cleanup of associated records.
 */
export async function deleteUserAccount(
  adminId: string,
  targetUserId: string
): Promise<{ success: boolean; message: string }> {
  if (adminId === targetUserId) {
    throw new AuthFailure(403, "Administrators cannot delete their own active account.");
  }

  const target = await db.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, email: true, firebaseUid: true, isAdmin: true },
  });

  if (!target) {
    throw new AuthFailure(404, "Target user not found.");
  }

  // Dependents use foreign-key cascades. Keep the immutable audit history and
  // commit the deletion and its audit row together so neither can be lost.
  await db.$transaction(async tx => {
    const admin = await tx.user.findUniqueOrThrow({ where: { id: adminId }, select: { email: true } });
    await tx.user.delete({ where: { id: targetUserId } });
    await tx.adminAuditLog.create({
      data: {
        actorId: adminId,
        actorEmail: admin.email,
        targetUserId,
        targetUserEmail: target.email,
        action: "DELETE_USER",
        reason: `Permanently deleted user account ${target.email} (${target.id})`,
      },
    });
  });

  return { success: true, message: `User ${target.email} was successfully deleted.` };
}

