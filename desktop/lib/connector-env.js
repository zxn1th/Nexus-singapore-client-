"use strict";

const fs = require("node:fs");
const { CONNECTOR_KEYS } = require("./secrets");

/**
 * Parses a minimal KEY=VALUE file (one pair per line, "#" comments, optional surrounding quotes).
 * Only keys listed in CONNECTOR_KEYS are returned; everything else is reported by name and dropped.
 * Values are never logged by this module.
 */
function parseConnectorEnv(text) {
  const accepted = {};
  const ignoredKeys = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (!CONNECTOR_KEYS.includes(key)) {
      ignoredKeys.push(key);
      continue;
    }
    if (value) accepted[key] = value;
  }
  return { accepted, ignoredKeys };
}

/**
 * Reads connectors.env from the data folder if present. Resolves to null when the file is absent.
 * The caller merges the values into the encrypted store and then calls removeConnectorEnv.
 */
function readConnectorEnv(envPath) {
  if (!fs.existsSync(envPath)) return null;
  return parseConnectorEnv(fs.readFileSync(envPath, "utf8"));
}

/** Deletes the plain-text file once its contents are safely in secrets.enc. */
function removeConnectorEnv(envPath) {
  fs.rmSync(envPath, { force: true });
}

module.exports = { parseConnectorEnv, readConnectorEnv, removeConnectorEnv };
