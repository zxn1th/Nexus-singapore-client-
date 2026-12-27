import "./lib/test-db.mjs"; // throwaway database and test-only secrets; must load first
import assert from "node:assert/strict";
import { oauthService } from "../lib/nexus/connectors/core/oauth-service";

async function runOAuthSuite() {
  console.log("\n============================================================");
  console.log("NEXUS PHASE 05 — OAUTH & STATE VERIFICATION SUITE");
  console.log("============================================================\n");

  const testUser = "usr_test_12345";
  const testWorkspace = "ws_test_sg_biz";
  const testConnector = "google_gmail";

  // 1. Generate encrypted state
  console.log("1. Generating cryptographically secure encrypted OAuth state...");
  const state = oauthService.generateState({
    userId: testUser,
    workspaceId: testWorkspace,
    connectorKey: testConnector,
  });
  assert(typeof state === "string" && state.length > 30, "State must be a non-trivial base64url string");
  console.log("   ✓ Generated tamper-proof state (Length:", state.length, "bytes)");

  // 2. Validate valid state
  console.log("2. Validating authentic state payload...");
  const validated = oauthService.validateState(state, testConnector);
  assert.equal(validated.userId, testUser, "User ID must match");
  assert.equal(validated.workspaceId, testWorkspace, "Workspace ID must match");
  assert.equal(validated.connectorKey, testConnector, "Connector Key must match");
  assert(validated.expiresAt > Date.now(), "State must not be expired");
  assert(typeof validated.nonce === "string" && validated.nonce.length >= 16, "Nonce must be present");
  console.log("   ✓ Authenticated state successfully decrypted and verified");

  // 3. Tamper detection
  console.log("3. Testing tamper detection on altered state ciphertext...");
  const tamperedState = state.slice(0, -6) + "XXXXXX";
  let tamperCaught = false;
  try {
    oauthService.validateState(tamperedState, testConnector);
  } catch (err) {
    tamperCaught = true;
    console.log("   ✓ Tampering detected and rejected:", err.message);
  }
  assert(tamperCaught, "Tampered state must be rejected by AES-256-GCM auth tag verification");

  // 4. Connector mismatch rejection
  console.log("4. Testing connector type binding validation...");
  let mismatchCaught = false;
  try {
    oauthService.validateState(state, "slack"); // Intentionally checking for Slack with a Gmail state
  } catch (err) {
    mismatchCaught = true;
    console.log("   ✓ Connector mismatch caught:", err.message);
  }
  assert(mismatchCaught, "Cross-connector state replay must be rejected");

  // 5. Expiration rejection
  console.log("5. Testing expired session rejection...");
  // We can simulate an expired payload by manually encrypting one with an old timestamp
  const { encryptSecret } = await import("../lib/ai/crypto");
  const expiredPayload = {
    userId: testUser,
    workspaceId: testWorkspace,
    connectorKey: testConnector,
    nonce: "test_nonce_12345",
    expiresAt: Date.now() - 10000, // 10 seconds in the past
  };
  const expiredEncrypted = Buffer.from(encryptSecret(JSON.stringify(expiredPayload))).toString("base64url");
  let expiredCaught = false;
  try {
    oauthService.validateState(expiredEncrypted, testConnector);
  } catch (err) {
    expiredCaught = true;
    console.log("   ✓ Expired session caught:", err.message);
  }
  assert(expiredCaught, "Expired state must be rejected");

  // 6. Redirect URI Derivation
  console.log("6. Verifying canonical absolute redirect URI derivation...");
  const redirectUri = oauthService.getRedirectUri("google_gmail");
  assert(redirectUri.includes("/api/connectors/oauth/callback/google_gmail"), "Must contain standard callback path");
  assert(!redirectUri.includes("//api"), "Must not have double slash formatting errors");
  console.log("   ✓ Canonical redirect URI:", redirectUri);

  console.log("7. Verifying the desktop app's own origin wins, even in a production build...");
  const before = { origin: process.env.NEXUS_APP_ORIGIN, env: process.env.NODE_ENV };
  process.env.NEXUS_APP_ORIGIN = "http://localhost:3000";
  process.env.NODE_ENV = "production";
  assert.equal(
    oauthService.getRedirectUri("google_gmail"),
    "http://localhost:3000/api/connectors/oauth/callback/google_gmail",
    "Google must be sent back to this PC, not the public website"
  );
  process.env.NEXUS_APP_ORIGIN = before.origin ?? "";
  if (before.origin === undefined) delete process.env.NEXUS_APP_ORIGIN;
  process.env.NODE_ENV = before.env;
  console.log("   ✓ Desktop origin used for redirects");

  console.log("\n============================================================");
  console.log("SUCCESS: All OAuth security and state tests PASSED (7/7)");
  console.log("============================================================\n");
}

runOAuthSuite().catch((err) => {
  console.error("OAuth test suite failed:", err);
  process.exit(1);
});
