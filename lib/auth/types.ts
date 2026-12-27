export class AuthFailure extends Error {
  public status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "AuthFailure";
    this.status = status;
  }
}

export interface UserSettings {
  locale: string; region: string; timezone: string; currency: string;
  timeFormat: string; dateFormat: string; reduceMotion: boolean;
  neuralAnimationLevel: string; soundEnabled: boolean;
  emailNotifications: boolean; approvalNotifications: boolean; taskNotifications: boolean;
}
export interface NexusUser {
  id: string; firebaseUid: string; email: string; displayName: string | null;
  firstName: string | null; lastName: string | null; emailVerified: boolean;
  settings: UserSettings;
  accessStatus?: string;
  subscriptionStatus?: string;
  subscriptionStartedAt?: string | null;
  subscriptionExpiresAt?: string | null;
  subscriptionPlan?: string | null;
  daysRemaining?: number | null;
  isSubscriptionValid?: boolean;
  hasActiveSubscription?: boolean;
  effectiveStatus?: string;
  trialStatus?: string;
  trialStartedAt?: string | null;
  trialEndsAt?: string | null;
  trialSecondsRemaining?: number | null;
  name?: string | null;
  lockReason?: string | null;
  isAdmin?: boolean;
  username?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCancelAtPeriodEnd?: boolean;
}
export const defaultSettings: UserSettings = {
  locale: "en-SG", region: "SG", timezone: "Asia/Singapore", currency: "SGD",
  timeFormat: "24h", dateFormat: "DD MMM YYYY", reduceMotion: false,
  neuralAnimationLevel: "FULL", soundEnabled: false,
  emailNotifications: true, approvalNotifications: true, taskNotifications: true,
};
export function userName(user: NexusUser) { return user.displayName || user.firstName || user.email.split("@")[0]; }
export function safeReturnPath(value: string | null | undefined) {
  if (!value || /[\\\x00-\x20]/.test(value)) return "/app";
  try {
    const url = new URL(value, "https://nexus.local");
    const isAllowed =
      url.origin === "https://nexus.local" &&
      (url.pathname === "/app" ||
        url.pathname.startsWith("/app/") ||
        url.pathname === "/karthik-nexusai" ||
        url.pathname.startsWith("/karthik-nexusai/"));
    return isAllowed ? `${url.pathname}${url.search}` : "/app";
  } catch {
    return "/app";
  }
}
