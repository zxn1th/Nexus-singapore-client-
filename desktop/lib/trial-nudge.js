"use strict";
// A friendly "your trial ends soon" note in the last days of the free trial, at most once a day,
// with a button to buy. Pure decision logic plus a tiny state file, so it can be tested in Node.
const fs = require("node:fs");
const path = require("node:path");

const NUDGE_DAYS = 2;
const DAY_MS = 86400000;

/** "YYYY-MM-DD" in Singapore time. */
function sgDay(now) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Whole days left in the trial, rounded up (1 = ends within the next 24 hours). */
function daysLeft(entitlement) {
  return Math.max(0, Math.ceil((entitlement?.msLeft || 0) / DAY_MS));
}

/** True when a trial is in its last NUDGE_DAYS days and today's note has not been shown yet. */
function shouldNudge(entitlement, lastShownDay, now = new Date()) {
  if (!entitlement || entitlement.mode !== "trial") return false;
  if (!(entitlement.msLeft > 0)) return false;
  if (daysLeft(entitlement) > NUDGE_DAYS) return false;
  return lastShownDay !== sgDay(now);
}

/** The words for the note. */
function nudgeText(entitlement) {
  const days = daysLeft(entitlement);
  const when = days <= 1 ? "ends today" : `ends in ${days} days`;
  return {
    title: `Your NEXUS trial ${when}`,
    message: `Your free trial ${when}.`,
    detail:
      "Keep NEXUS for S$29 a month (2 computers). Your brief, reminders, Telegram chat and saved work all stay as they are.\n\n" +
      "If you don't buy, NEXUS stops opening when the trial ends. Your data stays on this computer, so it is all there if you buy later.",
    buttons: ["Buy NEXUS", "Later"],
  };
}

function readLastShown(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")).lastShownDay || null;
  } catch {
    return null;
  }
}

function writeLastShown(file, now = new Date()) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ lastShownDay: sgDay(now) }));
  } catch {
    // Not being able to remember only means the note may show again; never block the app.
  }
}

module.exports = { NUDGE_DAYS, sgDay, daysLeft, shouldNudge, nudgeText, readLastShown, writeLastShown };
