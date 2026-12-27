/**
 * The NEXUS Owner's own username and email are reserved (Owner's decision, 2 Dec 2026, after
 * Durga's review). Owner-only test features recognise him by these, so nobody else may take them
 * when an account is created or its email changes. Accounts that already have them keep working.
 *
 * Desktop first-run setup has its own copy of this list in desktop/lib/reserved-identity.js
 * (plain JavaScript in the Electron app); npm run test:reserved-identity checks the two match.
 * Pure: no server imports.
 */

export const RESERVED_USERNAMES = ["karthiknexusaios"];
export const RESERVED_EMAILS = ["skaiorg24@gmail.com"];

export const RESERVED_NAME_MESSAGE = "This name is reserved. Please choose another.";
export const RESERVED_EMAIL_MESSAGE = "This email is reserved. Please use another.";

const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

/** Lower case, no spaces. For Gmail: dots in the name do not count and anything after + is dropped. */
export function normaliseEmail(email: string | null | undefined): string {
  const e = String(email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.split("+")[0].replace(/\./g, "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}

export function normaliseUsername(username: string | null | undefined): string {
  return String(username ?? "").trim().toLowerCase();
}

export function isReservedUsername(username: string | null | undefined): boolean {
  const u = normaliseUsername(username);
  return Boolean(u) && RESERVED_USERNAMES.includes(u);
}

export function isReservedEmail(email: string | null | undefined): boolean {
  const e = normaliseEmail(email);
  return Boolean(e) && RESERVED_EMAILS.map(normaliseEmail).includes(e);
}

/**
 * For accounts that come from Google or Firebase sign-in: blocked only when the reserved email is
 * new to this row (a create, or the email changing) AND the provider has not verified that the
 * person owns that inbox. A verified owner of the inbox is the Owner himself.
 */
export function blocksProviderEmail(p: { newEmail: string | null | undefined; currentEmail?: string | null; verified: boolean }): boolean {
  if (!isReservedEmail(p.newEmail)) return false;
  if (p.currentEmail && normaliseEmail(p.currentEmail) === normaliseEmail(p.newEmail)) return false;
  return !p.verified;
}
