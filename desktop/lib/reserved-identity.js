"use strict";

/**
 * The NEXUS Owner's username and email are reserved at desktop first-run setup (Owner's decision,
 * 2 Dec 2026). Same rules as lib/auth/reserved-identity.ts in the app; npm run test:reserved-identity
 * checks the two lists and the matching stay the same. Local accounts are typed, not verified, so
 * setup always refuses these. An existing install that already has them is not touched.
 */

const RESERVED_USERNAMES = ["karthiknexusaios"];
const RESERVED_EMAILS = ["skaiorg24@gmail.com"];
const RESERVED_NAME_MESSAGE = "This name is reserved. Please choose another.";
const RESERVED_EMAIL_MESSAGE = "This email is reserved. Please use another.";
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

function normaliseEmail(email) {
  const e = String(email == null ? "" : email).trim().toLowerCase();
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

function normaliseUsername(username) {
  return String(username == null ? "" : username).trim().toLowerCase();
}

function isReservedUsername(username) {
  const u = normaliseUsername(username);
  return Boolean(u) && RESERVED_USERNAMES.includes(u);
}

function isReservedEmail(email) {
  const e = normaliseEmail(email);
  return Boolean(e) && RESERVED_EMAILS.map(normaliseEmail).includes(e);
}

module.exports = {
  RESERVED_USERNAMES,
  RESERVED_EMAILS,
  RESERVED_NAME_MESSAGE,
  RESERVED_EMAIL_MESSAGE,
  normaliseEmail,
  normaliseUsername,
  isReservedUsername,
  isReservedEmail,
};
