import { addMonths } from "date-fns";
import { db } from "./db.ts";

export type AccessStatus = "PENDING_APPROVAL" | "ACTIVE" | "REJECTED" | "SUSPENDED" | "BANNED";
export type SubscriptionStatus = "INACTIVE" | "ACTIVE" | "EXPIRED" | "REVOKED";
export type EffectiveAccessStatus =
  | "TRIAL_ACTIVE"
  | "TRIAL_EXPIRED"
  | "SUBSCRIPTION_ACTIVE"
  | "PENDING_APPROVAL"
  | "PENDING_REVIEW"
  | "SUSPENDED"
  | "BANNED"
  | "REJECTED"
  | "REVOKED"
  | "EXPIRED"
  | "INACTIVE";
export type TrialStatus = "NOT_ELIGIBLE" | "ACTIVE" | "EXPIRED" | "CONVERTED";

export interface SubscriptionEvaluation {
  isAllowed: boolean;
  hasActiveSubscription: boolean;
  effectiveStatus: EffectiveAccessStatus;
  accessStatus: AccessStatus;
  subscriptionStatus: SubscriptionStatus;
  trialStatus: TrialStatus;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  trialSecondsRemaining: number | null;
  subscriptionStartedAt: Date | null;
  subscriptionExpiresAt: Date | null;
  subscriptionPlan: string | null;
  daysRemaining: number | null;
  lockReason: string | null;
  reason?: string;
  message: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
}

export class SubscriptionAccessError extends Error {
  public status: number;
  public code: string;
  public lockReason: string | null;
  public reason?: string;
  public subscriptionStatus?: string;
  public accessStatus?: string;
  public effectiveStatus?: string;
  public trialStatus?: string;

  constructor(
    status: number,
    message: string,
    code: string = "SUBSCRIPTION_REQUIRED",
    lockReason?: string | null,
    accessStatus?: string,
    subscriptionStatus?: string,
    effectiveStatus?: string,
    trialStatus?: string
  ) {
    super(message);
    this.name = "SubscriptionAccessError";
    this.status = status;
    this.code = code;
    this.lockReason = lockReason || null;
    this.reason = lockReason || undefined;
    this.accessStatus = accessStatus || (lockReason || undefined);
    this.subscriptionStatus = subscriptionStatus || (lockReason || undefined);
    this.effectiveStatus = effectiveStatus;
    this.trialStatus = trialStatus;
  }
}

/**
 * Evaluates subscription access entitlement against server time (UTC).
 * Rules:
 * 1. Authenticate user & evaluate strict account restrictions (BANNED, SUSPENDED, REJECTED, REVOKED).
 * 2. If user has active admin-approved paid subscription (accessStatus==ACTIVE && subscriptionStatus==ACTIVE && unexpired), ALLOW (SUBSCRIPTION_ACTIVE).
 * 3. Else if user has active 72-hour trial (current UTC < trialEndsAt), ALLOW (TRIAL_ACTIVE).
 * 4. Else if trial expired (current UTC >= trialEndsAt), DENY (TRIAL_EXPIRED).
 * 5. Else if user never had trial (existing user / backfilled), DENY (SUBSCRIPTION_EXPIRED / PENDING_APPROVAL / INACTIVE).
 */
function makeResult(data: {
  isAllowed: boolean;
  effectiveStatus: EffectiveAccessStatus;
  accessStatus: AccessStatus;
  subscriptionStatus: SubscriptionStatus;
  trialStatus: TrialStatus;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  trialSecondsRemaining: number | null;
  subscriptionStartedAt: Date | null;
  subscriptionExpiresAt: Date | null;
  subscriptionPlan: string | null;
  daysRemaining: number | null;
  lockReason: string | null;
  message: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
}): SubscriptionEvaluation {
  return {
    ...data,
    hasActiveSubscription: data.isAllowed,
    reason: data.lockReason || (data.isAllowed ? "ACTIVE" : "INACTIVE"),
    stripeCustomerId: data.stripeCustomerId ?? null,
    stripeSubscriptionId: data.stripeSubscriptionId ?? null,
    stripeCancelAtPeriodEnd: data.stripeCancelAtPeriodEnd ?? false,
  };
}

function evaluateSubscriptionCore(
  user: {
    accessStatus?: string | null;
    subscriptionStatus?: string | null;
    subscriptionStartedAt?: Date | null;
    subscriptionExpiresAt?: Date | null;
    subscriptionPlan?: string | null;
    trialStartedAt?: Date | null;
    trialEndsAt?: Date | null;
    trialGrantedBy?: string | null;
    trialReason?: string | null;
    isAdmin?: boolean | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    stripeCancelAtPeriodEnd?: boolean | null;
  } | null,
  currentDateOverride?: Date
): SubscriptionEvaluation {
  if (!user) {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "INACTIVE",
      accessStatus: "PENDING_APPROVAL",
      subscriptionStatus: "INACTIVE",
      trialStatus: "NOT_ELIGIBLE",
      trialStartedAt: null,
      trialEndsAt: null,
      trialSecondsRemaining: null,
      subscriptionStartedAt: null,
      subscriptionExpiresAt: null,
      subscriptionPlan: null,
      daysRemaining: null,
      lockReason: "DATABASE_ERROR",
      message: "User account state is uncertain or could not be loaded from database.",
    });
  }

  const now = currentDateOverride || new Date();
  const accessStatus = (user.accessStatus || "PENDING_APPROVAL") as AccessStatus;
  const subscriptionStatus = (user.subscriptionStatus || "INACTIVE") as SubscriptionStatus;
  const startedAt = user.subscriptionStartedAt ? new Date(user.subscriptionStartedAt) : null;
  const expiresAt = user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null;
  const trialStartedAt = user.trialStartedAt ? new Date(user.trialStartedAt) : null;
  const trialEndsAt = user.trialEndsAt ? new Date(user.trialEndsAt) : null;
  const plan = user.subscriptionPlan || "monthly";

  // Calculate base trial values
  const hasTrialRecord = trialEndsAt !== null;
  const isTrialTimeActive = hasTrialRecord && now.getTime() < trialEndsAt.getTime();
  const isTrialTimeExpired = hasTrialRecord && now.getTime() >= trialEndsAt.getTime();
  const trialSecs = isTrialTimeActive
    ? Math.max(0, Math.floor((trialEndsAt.getTime() - now.getTime()) / 1000))
    : isTrialTimeExpired
    ? 0
    : null;

  // Account level access restrictions take strict precedence
  if (accessStatus === "BANNED") {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "BANNED",
      accessStatus,
      subscriptionStatus,
      trialStatus: hasTrialRecord ? (isTrialTimeActive ? "ACTIVE" : "EXPIRED") : "NOT_ELIGIBLE",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: null,
      lockReason: "BANNED",
      message: "This account has been permanently restricted by an administrator.",
    });
  }

  if (accessStatus === "SUSPENDED") {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "SUSPENDED",
      accessStatus,
      subscriptionStatus,
      trialStatus: hasTrialRecord ? (isTrialTimeActive ? "ACTIVE" : "EXPIRED") : "NOT_ELIGIBLE",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: null,
      lockReason: "SUSPENDED",
      message: "This account is temporarily suspended by an administrator.",
    });
  }

  if (accessStatus === "REJECTED") {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "REJECTED",
      accessStatus,
      subscriptionStatus,
      trialStatus: hasTrialRecord ? (isTrialTimeActive ? "ACTIVE" : "EXPIRED") : "NOT_ELIGIBLE",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: null,
      lockReason: "REJECTED",
      message: "Your subscription access request was not approved.",
    });
  }

  // Subscription level restrictions
  if (subscriptionStatus === "REVOKED") {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "REVOKED",
      accessStatus,
      subscriptionStatus,
      trialStatus: hasTrialRecord ? (isTrialTimeActive ? "ACTIVE" : "EXPIRED") : "NOT_ELIGIBLE",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: null,
      lockReason: "REVOKED",
      message: "Your subscription access has been revoked by an administrator.",
    });
  }

  // Paid subscription check: valid admin-approved unexpired subscription
  const hasValidPaidSubscription =
    accessStatus === "ACTIVE" &&
    subscriptionStatus === "ACTIVE" &&
    expiresAt !== null &&
    now.getTime() < expiresAt.getTime();

  if (hasValidPaidSubscription) {
    const diffMs = expiresAt.getTime() - now.getTime();
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    const trialStatus: TrialStatus = trialStartedAt ? "CONVERTED" : "NOT_ELIGIBLE";

    return makeResult({
      isAllowed: true,
      effectiveStatus: "SUBSCRIPTION_ACTIVE",
      accessStatus,
      subscriptionStatus: "ACTIVE",
      trialStatus,
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining,
      lockReason: null,
      message: "Subscription is active.",
    });
  }

  // Active unexpired trial check (72 hours from server timestamp)
  if (isTrialTimeActive) {
    const trialDaysRemaining = Math.max(1, Math.ceil(trialSecs! / 86400));

    return makeResult({
      isAllowed: true,
      effectiveStatus: "TRIAL_ACTIVE",
      accessStatus,
      subscriptionStatus,
      trialStatus: "ACTIVE",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: trialSecs,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: trialDaysRemaining,
      lockReason: null,
      message: "3-day free trial is active.",
    });
  }

  // Expired trial check
  if (isTrialTimeExpired) {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "TRIAL_EXPIRED",
      accessStatus,
      subscriptionStatus: subscriptionStatus === "ACTIVE" ? "EXPIRED" : subscriptionStatus,
      trialStatus: "EXPIRED",
      trialStartedAt,
      trialEndsAt,
      trialSecondsRemaining: 0,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: 0,
      lockReason: "TRIAL_EXPIRED",
      message: "Your 3-day free trial has ended. An active monthly subscription is required to continue using NEXUS.",
    });
  }

  // Non-trial user: check subscription or pending status
  if (expiresAt && now.getTime() >= expiresAt.getTime()) {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "EXPIRED",
      accessStatus,
      subscriptionStatus: "EXPIRED",
      trialStatus: "NOT_ELIGIBLE",
      trialStartedAt: null,
      trialEndsAt: null,
      trialSecondsRemaining: null,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: 0,
      lockReason: "SUBSCRIPTION_EXPIRED",
      message: "Your monthly NEXUS subscription has expired.",
    });
  }

  if (accessStatus === "PENDING_APPROVAL") {
    return makeResult({
      isAllowed: false,
      effectiveStatus: "PENDING_APPROVAL",
      accessStatus,
      subscriptionStatus,
      trialStatus: "NOT_ELIGIBLE",
      trialStartedAt: null,
      trialEndsAt: null,
      trialSecondsRemaining: null,
      subscriptionStartedAt: startedAt,
      subscriptionExpiresAt: expiresAt,
      subscriptionPlan: plan,
      daysRemaining: null,
      lockReason: "PENDING_APPROVAL",
      message: "Account access request is pending administrator review and activation.",
    });
  }

  return makeResult({
    isAllowed: false,
    effectiveStatus: "INACTIVE",
    accessStatus,
    subscriptionStatus,
    trialStatus: "NOT_ELIGIBLE",
    trialStartedAt: null,
    trialEndsAt: null,
    trialSecondsRemaining: null,
    subscriptionStartedAt: startedAt,
    subscriptionExpiresAt: expiresAt,
    subscriptionPlan: plan,
    daysRemaining: null,
    lockReason: "INACTIVE",
    message: "An active monthly subscription is required to access NEXUS.",
  });
}

export function evaluateSubscription(
  user: {
    accessStatus?: string | null;
    subscriptionStatus?: string | null;
    subscriptionStartedAt?: Date | null;
    subscriptionExpiresAt?: Date | null;
    subscriptionPlan?: string | null;
    trialStartedAt?: Date | null;
    trialEndsAt?: Date | null;
    trialGrantedBy?: string | null;
    trialReason?: string | null;
    isAdmin?: boolean | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    stripeCancelAtPeriodEnd?: boolean | null;
  } | null,
  currentDateOverride?: Date
): SubscriptionEvaluation {
  const result = evaluateSubscriptionCore(user, currentDateOverride);
  return {
    ...result,
    stripeCustomerId: user?.stripeCustomerId ?? null,
    stripeSubscriptionId: user?.stripeSubscriptionId ?? null,
    stripeCancelAtPeriodEnd: Boolean(user?.stripeCancelAtPeriodEnd),
  };
}

/**
 * Calculates a monthly period with calendar-aware month-end arithmetic.
 * For renewal: extends from existing future expiry if still active, otherwise from current server time.
 */
export function calculateSubscriptionPeriod(
  currentExpiry?: Date | null,
  months: number = 1,
  baseDateOverride?: Date
): { startAt: Date; expiresAt: Date } {
  const now = baseDateOverride || new Date();
  const isFutureActive = currentExpiry && new Date(currentExpiry).getTime() > now.getTime();
  const baseDate = isFutureActive ? new Date(currentExpiry!) : now;
  const expiresAt = addMonths(baseDate, months);
  return {
    startAt: isFutureActive ? (currentExpiry ? new Date(currentExpiry) : now) : now,
    expiresAt,
  };
}

/**
 * Validates and returns the configured Instagram contact URL.
 * Enforces HTTPS and Instagram domain.
 */
export function getValidatedInstagramUrl(overrideUrl?: string): { url: string | null; isConfigured: boolean; error?: string } {
  const raw = (arguments.length > 0 ? overrideUrl : process.env.NEXUS_SUBSCRIPTION_INSTAGRAM_URL)?.trim();
  if (!raw) {
    return { url: null, isConfigured: false, error: "Subscription contact is not configured yet." };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") {
      return { url: null, isConfigured: false, error: "Invalid Instagram URL protocol (HTTPS required)." };
    }
    const host = parsed.hostname.toLowerCase();
    if (parsed.username || parsed.password || parsed.port || (host !== "instagram.com" && !host.endsWith(".instagram.com"))) {
      return { url: null, isConfigured: false, error: "Invalid Instagram URL hostname." };
    }
    return { url: parsed.toString(), isConfigured: true };
  } catch {
    return { url: null, isConfigured: false, error: "Malformed Instagram URL configuration." };
  }
}

/**
 * Returns the configured display price string, if set.
 */
export function getSubscriptionPriceDisplay(): string | null {
  const raw = process.env.NEXUS_SUBSCRIPTION_PRICE_DISPLAY?.trim();
  return raw && raw.length > 0 ? raw : null;
}

/**
 * Checks whether an authenticated identity matches the server administrator configuration.
 */
export function isUserConfiguredAdmin(user: {
  id?: string | null;
  firebaseUid?: string | null;
  email?: string | null;
  isAdmin?: boolean | null;
  username?: string | null;
  role?: string | null;
  admin?: boolean | null;
  claims?: Record<string, unknown> | null;
}): boolean {
  // Authoritative database / verified session admin flag
  if (user.isAdmin === true || user.admin === true || user.role === "admin" || user.role === "ADMIN") {
    return true;
  }

  if (user.claims && (user.claims.admin === true || user.claims.role === "admin" || user.claims.isAdmin === true)) {
    return true;
  }

  // A name, mailbox or display value is never an administrator grant.
  const adminUid = process.env.NEXUS_ADMIN_UID?.trim();
  return Boolean(adminUid && user.firebaseUid === adminUid);
}

/**
 * Authoritative server check for user subscription status directly against database.
 */
export async function getUserSubscriptionStatus(userId: string): Promise<SubscriptionEvaluation> {
  try {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        accessStatus: true,
        subscriptionStatus: true,
        subscriptionStartedAt: true,
        subscriptionExpiresAt: true,
        subscriptionPlan: true,
        trialStartedAt: true,
        trialEndsAt: true,
        trialGrantedBy: true,
        trialReason: true,
        isAdmin: true,
        firebaseUid: true,
        email: true,
        username: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        stripeCancelAtPeriodEnd: true,
        stripeCurrentPeriodEnd: true,
      },
    });

    return evaluateSubscription(user);
  } catch (err: unknown) {
    console.error("[SUBSCRIPTION] Error retrieving user subscription:", err);
    return makeResult({
      isAllowed: false,
      effectiveStatus: "INACTIVE",
      accessStatus: "PENDING_APPROVAL",
      subscriptionStatus: "INACTIVE",
      trialStatus: "NOT_ELIGIBLE",
      trialStartedAt: null,
      trialEndsAt: null,
      trialSecondsRemaining: null,
      subscriptionStartedAt: null,
      subscriptionExpiresAt: null,
      subscriptionPlan: null,
      daysRemaining: null,
      lockReason: "DATABASE_ERROR",
      message: "Database error verifying subscription state.",
    });
  }
}

/**
 * Reusable server guard for backend actions and routes.
 * Throws SubscriptionAccessError if user does not hold an active, unexpired trial or subscription.
 */
export async function requireActiveSubscription(
  userId: string
): Promise<SubscriptionEvaluation> {
  const evaluation = await getUserSubscriptionStatus(userId);
  if (!evaluation.isAllowed) {
    const code = evaluation.lockReason === "TRIAL_EXPIRED" ? "TRIAL_EXPIRED" : "SUBSCRIPTION_REQUIRED";
    throw new SubscriptionAccessError(
      403,
      evaluation.message,
      code,
      evaluation.lockReason,
      evaluation.accessStatus,
      evaluation.subscriptionStatus,
      evaluation.effectiveStatus,
      evaluation.trialStatus
    );
  }
  return evaluation;
}

