const { createHash } = require("node:crypto");

// Next inlines the public configuration when it builds the browser assets.
// Use only a digest in the server config so the launcher can detect mismatches.
function clientFingerprint(env) {
  const entries = Object.keys(env).filter(name => name.startsWith("NEXT_PUBLIC_") && env[name])
    .sort().map(name => [name, env[name]]);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

function exposedCredentials(env) {
  const privateValues = new Set(Object.entries(env).filter(([name, value]) =>
    !name.startsWith("NEXT_PUBLIC_") && /_(SECRET|PRIVATE_KEY|API_KEY|TOKEN|PASSWORD|ENCRYPTION_KEY|SECRET_KEY)$/.test(name)
    && value && value.length >= 12).map(([, value]) => value));
  return Object.entries(env).some(([name, value]) => name.startsWith("NEXT_PUBLIC_") && value &&
    (privateValues.has(value) || /_(SECRET|SECRET_KEY|PRIVATE_KEY|TOKEN|PASSWORD|ENCRYPTION_KEY)$/.test(name) ||
     (name.endsWith("_API_KEY") && name !== "NEXT_PUBLIC_FIREBASE_API_KEY")));
}
module.exports = { clientFingerprint, exposedCredentials };
