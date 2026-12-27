// Checks the "your trial ends soon" note: last 2 days only, once a day, never for paid users.
// Run: npm run test:trial-nudge
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const t = require("../desktop/lib/trial-nudge.js");
const { TRIAL_DAYS } = require("../desktop/lib/license.js");
const D = 86400000;
const now = new Date("2026-11-11T02:00:00Z");

assert.equal(TRIAL_DAYS, 7, "7-day trial");
assert.equal(t.shouldNudge({ mode: "trial", msLeft: 5 * D }, null, now), false, "not before the last 2 days");
assert.equal(t.shouldNudge({ mode: "trial", msLeft: 2 * D }, null, now), true, "2 days left");
assert.equal(t.shouldNudge({ mode: "trial", msLeft: 0.5 * D }, "2026-11-11", now), false, "once a day (Singapore date)");
assert.equal(t.shouldNudge({ mode: "trial", msLeft: 0.5 * D }, "2026-11-10", now), true, "again the next day");
assert.equal(t.shouldNudge({ mode: "licensed", msLeft: D }, null, now), false, "never for paid users");
assert.equal(t.shouldNudge({ mode: "trial", msLeft: 0 }, null, now), false, "not after the trial ended");
assert.match(t.nudgeText({ mode: "trial", msLeft: 0.5 * D }).title, /ends today/);
assert.match(t.nudgeText({ mode: "trial", msLeft: 1.5 * D }).title, /ends in 2 days/);
assert.match(t.nudgeText({ mode: "trial", msLeft: D }).detail, /S\$29 a month/);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-nudge-"));
const file = path.join(dir, "trial-nudge.json");
assert.equal(t.readLastShown(file), null);
t.writeLastShown(file, now);
assert.equal(t.readLastShown(file), "2026-11-11");
fs.rmSync(dir, { recursive: true, force: true });
console.log("trial nudge: 11 checks passed");
