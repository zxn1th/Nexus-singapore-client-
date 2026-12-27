#!/usr/bin/env node
/**
 * NEXUS Workforce OS - Secret Rotation Utility
 * 
 * Rotates all cryptographic secrets in .env with fresh 256-bit random keys:
 * - SESSION_SECRET
 * - NEXUS_CREDENTIAL_ENCRYPTION_KEY
 * - ENCRYPTION_SECRET
 * - JWT_SECRET
 * 
 * Clears revoked plaintext API keys and OAuth secrets.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ENV_PATH = path.resolve(process.cwd(), ".env");

if (!fs.existsSync(ENV_PATH)) {
  console.error("Error: .env file does not exist at", ENV_PATH);
  process.exit(1);
}

let content = fs.readFileSync(ENV_PATH, "utf-8");

const keysToRotate = {
  SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
  NEXUS_CREDENTIAL_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
  ENCRYPTION_SECRET: crypto.randomBytes(32).toString("hex"),
  JWT_SECRET: crypto.randomBytes(32).toString("hex"),
};

for (const [key, newVal] of Object.entries(keysToRotate)) {
  const regex = new RegExp(`^${key}=.*$`, "m");
  if (regex.test(content)) {
    content = content.replace(regex, `${key}="${newVal}"`);
  } else {
    content += `\n${key}="${newVal}"`;
  }
}

// Clear any leaked Google OAuth secret, Stripe secret, or raw private keys
content = content.replace(/^GOOGLE_CLIENT_SECRET=.*$/m, 'GOOGLE_CLIENT_SECRET=""');
content = content.replace(/^GOOGLE_CONNECTOR_CLIENT_SECRET=.*$/m, 'GOOGLE_CONNECTOR_CLIENT_SECRET=""');
content = content.replace(/^FIREBASE_PRIVATE_KEY=.*$/m, '');
content = content.replace(/^STRIPE_SECRET_KEY=.*$/m, 'STRIPE_SECRET_KEY="sk_test_placeholder"');
content = content.replace(/^STRIPE_WEBHOOK_SECRET=.*$/m, 'STRIPE_WEBHOOK_SECRET="whsec_placeholder"');

// Clean up any double empty lines from removal
content = content.replace(/\n\s*\n\s*\n/g, '\n\n');

fs.writeFileSync(ENV_PATH, content, "utf-8");

console.log("Successfully rotated all NEXUS cryptographic keys in .env:");
for (const key of Object.keys(keysToRotate)) {
  console.log(`  - ${key}: [ROTATED 256-BIT KEY]`);
}
console.log("  - Cleared GOOGLE_CLIENT_SECRET & GOOGLE_CONNECTOR_CLIENT_SECRET");
