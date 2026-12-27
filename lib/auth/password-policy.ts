/**
 * The password rule (minimum 8 characters) lives in one place, desktop/lib/password-policy.js, so
 * first-run setup in the desktop shell and every later password change use the same number.
 * This file has no Node imports: client components may import it.
 */
export { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH, passwordProblem } from "../../desktop/lib/password-policy.js";
