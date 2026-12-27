import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

const keyNames = ["SESSION_SECRET", "NEXUS_CREDENTIAL_ENCRYPTION_KEY", "ENCRYPTION_SECRET", "JWT_SECRET"];

/** Preserve existing values, comments and provider configuration. Never print secret material. */
export function initializeEnvironment(directory, environment = process.env) {
  const file = path.join(directory, ".env");
  const exists = fs.existsSync(file);
  const source = fs.readFileSync(exists ? file : path.join(directory, ".env.example"), "utf8");
  const parsed = parseEnv(source);
  // Existing connectors can depend on the earlier SESSION_SECRET or
  // ENCRYPTION_SECRET fallback. Never shadow their key with a freshly generated value.
  const active = key => environment[key] || parsed[key];
  const legacyKey = !active("NEXUS_CREDENTIAL_ENCRYPTION_KEY") && (active("SESSION_SECRET") || active("ENCRYPTION_SECRET"));
  if (legacyKey && !active("SESSION_SECRET") && !active("JWT_SECRET")) {
    throw new Error("Pin the existing encryption key as NEXUS_CREDENTIAL_ENCRYPTION_KEY before initializing this legacy installation.");
  }
  let next = source;
  for (const key of keyNames) {
    if (active(key)) continue;
    if (legacyKey && key === "NEXUS_CREDENTIAL_ENCRYPTION_KEY") continue;
    if (active("JWT_SECRET") && key === "SESSION_SECRET") continue;
    const line = key + '="' + randomBytes(32).toString("hex") + '"';
    if (Object.hasOwn(parsed, key)) {
      const empty = new RegExp("^([ \\t]*(?:export[ \\t]+)?" + key + "[ \\t]*=[ \\t]*)(?:\"\"|'')?([ \\t]*(?:#.*)?)$", "m");
      if (!empty.test(next)) throw new Error("Check the local environment file for an invalid setting: " + key);
      next = next.replace(empty, line + "$2");
    } else {
      next += "\n" + line + "\n";
    }
  }
  if (exists && source === next) return;
  if (!exists) {
    fs.writeFileSync(file, next, { flag: "wx", mode: 0o600 });
    return;
  }
  const temp = file + "." + randomUUID() + ".local";
  try {
    fs.writeFileSync(temp, next, { flag: "wx", mode: 0o600 });
    if (fs.readFileSync(file, "utf8") !== source) throw new Error("Local configuration changed during setup. Retry setup.");
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}
