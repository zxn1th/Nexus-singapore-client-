"use strict";

const fs = require("node:fs");

const DEFAULT_CONFIG = Object.freeze({
  // The desktop server binds 127.0.0.1 on this port when it is free, otherwise a random free port.
  // The Next.js build bakes NEXT_PUBLIC_APP_URL=http://localhost:3000, so 3000 keeps OAuth
  // redirect URIs predictable for users who configure connectors.
  preferredPort: 3000,
  // Milliseconds to wait for the embedded server to answer /api/ready.
  serverStartTimeoutMs: 120000,
});

function loadConfig(configPath) {
  let fromDisk = {};
  if (fs.existsSync(configPath)) {
    try {
      fromDisk = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch (error) {
      throw new Error(`config.json is not valid JSON (${configPath}): ${error.message}`);
    }
  } else {
    fs.writeFileSync(configPath, JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  }
  const merged = { ...DEFAULT_CONFIG, ...fromDisk };
  if (!Number.isInteger(merged.preferredPort) || merged.preferredPort < 0 || merged.preferredPort > 65535) {
    throw new Error("config.json: preferredPort must be an integer between 0 and 65535");
  }
  if (!Number.isInteger(merged.serverStartTimeoutMs) || merged.serverStartTimeoutMs < 5000) {
    throw new Error("config.json: serverStartTimeoutMs must be an integer >= 5000");
  }
  return merged;
}

module.exports = { loadConfig, DEFAULT_CONFIG };
