/**
 * Connection health in plain words: how a provider error changes a connection's status,
 * the message saved on the connection, and the label the Connections page and the
 * Integration Hub show. No server imports, so client components can use it too.
 */

export type ConnectionHealthKind = "connected" | "reconnect" | "permission" | "busy" | "error" | "not_connected";

export interface ConnectionHealth {
  kind: ConnectionHealthKind;
  label: string;
  /** The account is still linked: the page offers Test, Permissions and Disconnect (connected, busy, error). */
  usable: boolean;
  /** Only a fresh login fixes it (login expired, permission removed). */
  needsReconnect: boolean;
}

const HEALTH: Record<ConnectionHealthKind, ConnectionHealth> = {
  connected: { kind: "connected", label: "Connected", usable: true, needsReconnect: false },
  reconnect: { kind: "reconnect", label: "Reconnect needed", usable: false, needsReconnect: true },
  permission: { kind: "permission", label: "Permission removed", usable: false, needsReconnect: true },
  busy: { kind: "busy", label: "Busy, try later", usable: true, needsReconnect: false },
  error: { kind: "error", label: "Error", usable: true, needsReconnect: false },
  not_connected: { kind: "not_connected", label: "Not connected", usable: false, needsReconnect: false },
};

/** Provider error codes (from connectorFetch or an adapter) that mean the login no longer works. */
const REAUTH_CODES = new Set(["AUTH_EXPIRED", "AUTH_MISSING", "REFRESH_FAILED", "INSTAGRAM_190"]);
/** Codes that mean the account is fine but a permission NEXUS needs was removed. */
const PERMISSION_CODES = new Set(["PERMISSION_DENIED", "INSTAGRAM_10", "INSTAGRAM_200"]);
export const RATE_LIMITED_CODE = "RATE_LIMITED";

export type ProviderErrorOutcome = "REAUTH_REQUIRED" | "PERMISSION_REVOKED" | "RATE_LIMITED" | null;

/** What a failed provider call means for the connection, or null when it says nothing about it. */
export function classifyProviderError(code: string | undefined | null): ProviderErrorOutcome {
  if (!code) return null;
  if (REAUTH_CODES.has(code)) return "REAUTH_REQUIRED";
  if (PERMISSION_CODES.has(code)) return "PERMISSION_REVOKED";
  if (code === RATE_LIMITED_CODE) return "RATE_LIMITED";
  return null;
}

/** The plain-English message saved as lastErrorMessage, e.g. "Instagram needs you to reconnect: the login expired." */
export function plainConnectionMessage(connectorName: string, outcome: Exclude<ProviderErrorOutcome, null> | "ERROR"): string {
  const name = connectorName?.trim() || "This connection";
  switch (outcome) {
    case "REAUTH_REQUIRED":
      return `${name} needs you to reconnect: the login expired.`;
    case "PERMISSION_REVOKED":
      return `${name} needs you to reconnect: a permission NEXUS uses was removed.`;
    case "RATE_LIMITED":
      return `${name} is busy right now. Try again in a few minutes.`;
    default:
      return `${name} returned an error. Try again, or reconnect if it keeps happening.`;
  }
}

/**
 * The label for a connection. A rate limit keeps the connection CONNECTED (calls still run)
 * and is recorded as lastErrorCode RATE_LIMITED until the next successful call clears it.
 */
export function connectionHealth(status: string | undefined | null, lastErrorCode?: string | null): ConnectionHealth {
  switch (status) {
    case "CONNECTED":
      return lastErrorCode === RATE_LIMITED_CODE ? HEALTH.busy : HEALTH.connected;
    case "RATE_LIMITED":
      return HEALTH.busy;
    case "REAUTH_REQUIRED":
    case "EXPIRED":
      return HEALTH.reconnect;
    case "PERMISSION_REVOKED":
      return HEALTH.permission;
    case "ERROR":
      return HEALTH.error;
    default:
      return HEALTH.not_connected;
  }
}
