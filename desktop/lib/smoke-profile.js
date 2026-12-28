"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PREFIX = "nexus-desktop-smoke-";
const MARKER = ".nexus-smoke-profile";

// The two smoke launches must share a fresh, disposable profile. A stray flag
// must never create an owner, change settings or clear the user's actual cache.
function createSmokeProfile() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  fs.writeFileSync(path.join(profile, MARKER), "", { flag: "wx", mode: 0o600 });
  return profile;
}

function isSmokeProfile(profile) {
  if (!profile || !path.isAbsolute(profile)) return false;
  try {
    const resolved = fs.realpathSync(profile);
    return path.dirname(resolved) === fs.realpathSync(os.tmpdir()) &&
      path.basename(resolved).startsWith(PREFIX) &&
      fs.lstatSync(path.join(resolved, MARKER)).isFile();
  } catch {
    return false;
  }
}

module.exports = { createSmokeProfile, isSmokeProfile };
