import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TOUR_STEP_IDS, type SetupProgress } from "../../ai/setup-tour";

/**
 * Anonymous usage steps: the only things NEXUS ever reports, and only after the user
 * said yes. A step is a name and a time; there is no workspace, file, message, email
 * or key in it. The PC is identified by a random id made when consent is given (and made
 * afresh each time it is switched on again). The device id the license server knows is
 * never sent and the random id is not derived from it, so the two cannot be joined.
 */
export const USAGE_EVENTS = ["installed", "ai_ready", "first_task", "tour_step", "returned_week2"] as const;
export type UsageEvent = (typeof USAGE_EVENTS)[number];

export const TOUR_STEP_FIRST = 1;
export const TOUR_STEP_LAST = 4;
/** "Came back in week two": an app start 7 to 14 days after the first start. */
export const WEEK2_FROM_DAYS = 7;
export const WEEK2_TO_DAYS = 14;
const DAY_MS = 24 * 3600 * 1000;
const MAX_VERSION_LENGTH = 32;
const VERSION_RE = /^[0-9A-Za-z.+-]+$/;

/** Exactly what goes over the wire. deviceHash carries the random telemetry id; step is only present for tour_step. */
export interface UsageBody {
  deviceHash: string;
  event: UsageEvent;
  step?: number;
  appVersion: string;
  at: string;
}

export function isUsageEvent(value: unknown): value is UsageEvent {
  return typeof value === "string" && (USAGE_EVENTS as readonly string[]).includes(value);
}

export function isValidTourStep(step: unknown): step is number {
  return Number.isInteger(step) && (step as number) >= TOUR_STEP_FIRST && (step as number) <= TOUR_STEP_LAST;
}

const TELEMETRY_ID_RE = /^[0-9a-f]{64}$/;

/** 32 random bytes as 64 lowercase hex: the shape the server expects, but random, not a hash. */
export function newTelemetryId(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function isTelemetryId(value: unknown): value is string {
  return typeof value === "string" && TELEMETRY_ID_RE.test(value);
}

/** The local dedupe key: one per event, and one per tour step ("tour_step:2"). */
export function eventKey(event: UsageEvent, step?: number): string {
  return event === "tour_step" ? `tour_step:${step}` : event;
}

/** Builds the request body, or throws when the event or step is not one we send. */
export function buildUsageBody(input: {
  telemetryId: string;
  event: UsageEvent;
  step?: number;
  appVersion: string;
  at: Date;
}): UsageBody {
  if (!isTelemetryId(input.telemetryId)) throw new Error("No telemetry id.");
  if (!isUsageEvent(input.event)) throw new Error(`Unknown usage event: ${String(input.event)}`);
  if (input.event === "tour_step" && !isValidTourStep(input.step)) throw new Error("tour_step needs a step from 1 to 4.");
  const body: UsageBody = {
    deviceHash: input.telemetryId,
    event: input.event,
    appVersion: cleanVersion(input.appVersion),
    at: input.at.toISOString(),
  };
  if (input.event === "tour_step") body.step = input.step;
  return body;
}

export function telemetryUrl(): string {
  const server = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
  return `${server}/api/telemetry`;
}

function cleanVersion(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  return value && value.length <= MAX_VERSION_LENGTH && VERSION_RE.test(value) ? value : "dev";
}

function versionFromJson(file: string, field: string): string | null {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    return typeof data[field] === "string" ? (data[field] as string) : null;
  } catch {
    return null;
  }
}

/**
 * The app version: the desktop app passes NEXUS_APP_VERSION; otherwise the build info the
 * desktop bundle carries (nexus-desktop-build.json), then package.json, then "dev".
 */
export function readAppVersion(cwd: string = process.cwd()): string {
  const fromEnv = process.env.NEXUS_APP_VERSION;
  if (fromEnv) return cleanVersion(fromEnv);
  const fromBuild = versionFromJson(path.join(cwd, "nexus-desktop-build.json"), "appVersion");
  if (fromBuild) return cleanVersion(fromBuild);
  return cleanVersion(versionFromJson(path.join(cwd, "package.json"), "version"));
}

/** True when an app start now counts as "came back in week two". */
export function isSecondWeekReturn(firstStartAt: Date, now: Date): boolean {
  const days = (now.getTime() - firstStartAt.getTime()) / DAY_MS;
  return days >= WEEK2_FROM_DAYS && days < WEEK2_TO_DAYS;
}

/** Tour steps (1-4, in tour order) finished by this save that were not finished before it. */
export function newlyFinishedTourSteps(before: SetupProgress, after: SetupProgress): number[] {
  const steps: number[] = [];
  TOUR_STEP_IDS.forEach((id, index) => {
    if (!before.steps[id] && after.steps[id]) steps.push(index + 1);
  });
  return steps;
}

/** Tour step 2 is "Run one agent for real": finishing it also counts as the first task. */
export const FIRST_TASK_TOUR_STEP = TOUR_STEP_IDS.indexOf("agent") + 1;
