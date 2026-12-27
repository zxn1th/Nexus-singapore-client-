"use strict";

/**
 * The one rule for every password that is set on this computer: first-run setup (desktop/lib/db.js)
 * and changing it later (lib/auth/admin-service.ts, through lib/auth/password-policy.ts).
 * Plain JavaScript with no imports, so the desktop shell, the server and the browser can all use it.
 */
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

/** What is wrong with a password, in plain words, or null when it is fine. */
function passwordProblem(password, label = "Password") {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `${label} must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) return `${label} is too long (${MAX_PASSWORD_LENGTH} characters max).`;
  return null;
}

module.exports = { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH, passwordProblem };
