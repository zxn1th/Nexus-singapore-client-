import type { SetupProgress } from "../../ai/setup-tour";
import {
  FIRST_TASK_TOUR_STEP,
  buildUsageBody,
  eventKey,
  isSecondWeekReturn,
  isTelemetryId,
  isUsageEvent,
  isValidTourStep,
  newTelemetryId,
  newlyFinishedTourSteps,
  readAppVersion,
  telemetryUrl,
  type UsageBody,
  type UsageEvent,
} from "./events";
import { prismaTelemetryStore, type TelemetryStore } from "./store";

/**
 * Sends the anonymous usage steps, only when the user said yes in the first-run window,
 * on Getting started or in Settings. Every call here is fire-and-forget: it never throws,
 * never waits on the network in the user's request, and gives up quietly. Steps wait in
 * memory while the PC is offline and are retried on the next tick (1 minute, doubling up
 * to 30 minutes). Each step is sent at most once per telemetry id (the server dedupes too).
 * Only the desktop app (NEXUS_DESKTOP=1) sends anything; the device id is never used here.
 */

const SEND_TIMEOUT_MS = 5000;
const RETRY_BASE_MS = 60 * 1000;
const RETRY_MAX_MS = 30 * 60 * 1000;
const LOG_PREFIX = "[NEXUS TELEMETRY]";

interface FetchInit {
  method: "POST";
  headers: Record<string, string>;
  body: string;
  signal: AbortSignal;
}
export type TelemetryFetch = (url: string, init: FetchInit) => Promise<{ ok: boolean; status: number }>;

interface StepRequest {
  event: UsageEvent;
  step?: number;
}
interface QueuedStep {
  key: string;
  body: UsageBody;
}
type SendOutcome = "sent" | "refused" | "retry";

const defaultFetch: TelemetryFetch = (url, init) => fetch(url, init);
let fetchImpl: TelemetryFetch = defaultFetch;
let store: TelemetryStore = prismaTelemetryStore;
let clock: () => Date = () => new Date();
let autoFlush = true;
let appVersion: string | null = null;

const queue: QueuedStep[] = [];
/** Keys queued, in flight, or refused by the server in this session, so nothing is queued twice. */
const handled = new Set<string>();
let failures = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;
/** Queue changes and sends run one at a time. */
let work: Promise<unknown> = Promise.resolve();
let warned = false;

function warn(message: string, error?: unknown): void {
  if (warned) return; // one line is enough; telemetry must never fill the log
  warned = true;
  console.warn(`${LOG_PREFIX} ${message}`, error instanceof Error ? error.message : error ?? "");
}

function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = work.then(fn, fn);
  work = next.catch(() => undefined);
  return next;
}

function clearQueue(): void {
  queue.length = 0;
  handled.clear();
  failures = 0;
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Test hook: a fake server, an in-memory store and a fixed clock. Pass null to restore. */
export function setTelemetryTestHooks(
  hooks: { fetch?: TelemetryFetch; store?: TelemetryStore; now?: () => Date; autoFlush?: boolean } | null
): void {
  fetchImpl = hooks?.fetch || defaultFetch;
  store = hooks?.store || prismaTelemetryStore;
  clock = hooks?.now || (() => new Date());
  autoFlush = hooks?.autoFlush ?? true;
  appVersion = null;
  warned = false;
  clearQueue();
}

/** For tests: resolves once every tracked step has been queued (or skipped). */
export function whenTelemetryIdle(): Promise<void> {
  return work.then(() => undefined);
}

export function queuedUsageSteps(): string[] {
  return queue.map((item) => item.key);
}

function scheduleFlush(delayMs: number): void {
  if (!autoFlush || timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushUsage().catch((error) => warn("Could not send usage steps.", error));
  }, delayMs);
  timer.unref?.();
}

function isDesktopApp(): boolean {
  return process.env.NEXUS_DESKTOP === "1";
}

/** Queues "installed" (when not sent yet) followed by the given steps, if the user said yes. */
async function enqueue(steps: StepRequest[]): Promise<void> {
  if (!isDesktopApp()) return;
  let state = await store.read();
  if (state.consent !== true) return;
  // A "yes" saved without an id (older first-run window, damaged value): make the id now.
  if (!isTelemetryId(state.telemetryId)) state = await store.rotateId(newTelemetryId());
  const telemetryId = state.telemetryId as string;
  appVersion ??= readAppVersion();
  const at = clock();
  for (const s of [{ event: "installed" as const }, ...steps]) {
    const key = eventKey(s.event, s.step);
    if (state.sentEvents.includes(key) || handled.has(key)) continue;
    handled.add(key);
    queue.push({ key, body: buildUsageBody({ telemetryId, event: s.event, step: s.step, appVersion, at }) });
  }
  if (queue.length) scheduleFlush(0);
}

async function post(body: UsageBody): Promise<SendOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetchImpl(telemetryUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.ok) return "sent";
    if (res.status === 408 || res.status === 429 || res.status >= 500) return "retry";
    return "refused";
  } catch {
    return "retry"; // offline, DNS, timeout
  } finally {
    clearTimeout(timeout);
  }
}

async function sendQueued(): Promise<void> {
  if (!queue.length) return;
  const state = await store.read();
  if (state.consent !== true || !isDesktopApp()) {
    clearQueue(); // switched off since these were queued
    return;
  }
  while (queue.length) {
    const outcome = await post(queue[0].body);
    if (outcome === "retry") {
      failures += 1;
      scheduleFlush(Math.min(RETRY_BASE_MS * 2 ** (failures - 1), RETRY_MAX_MS));
      return;
    }
    const item = queue.shift() as QueuedStep;
    failures = 0;
    if (outcome === "sent") {
      await store.markSent(item.key).catch((error) => warn("Could not record a sent usage step.", error));
    }
  }
}

/** Sends what is queued now. The background timer calls this; tests call it directly. */
export function flushUsage(): Promise<void> {
  if (!flushing) {
    flushing = serial(sendQueued).finally(() => {
      flushing = null;
    });
  }
  return flushing;
}

/** Reports one usage step. Safe to call from any request: never throws, never blocks. */
export function trackUsage(event: UsageEvent, step?: number): void {
  try {
    const valid = isUsageEvent(event) && (event === "tour_step" ? isValidTourStep(step) : step === undefined);
    if (!valid) return;
    void serial(() => enqueue([{ event, step }])).catch((error) => warn("Could not queue a usage step.", error));
  } catch (error) {
    warn("Could not queue a usage step.", error);
  }
}

/** A Getting started save: each newly finished tour step, and step 2 also counts as the first task. */
export function trackTourProgress(before: SetupProgress, after: SetupProgress): void {
  try {
    for (const step of newlyFinishedTourSteps(before, after)) {
      trackUsage("tour_step", step);
      if (step === FIRST_TASK_TOUR_STEP) trackUsage("first_task");
    }
  } catch (error) {
    warn("Could not read tour progress for usage steps.", error);
  }
}

/** Runs when the server starts: remembers the first start, and reports a week-two return. */
export async function recordAppStart(): Promise<void> {
  try {
    const state = await store.read();
    const steps: StepRequest[] = isSecondWeekReturn(state.firstStartAt, clock()) ? [{ event: "returned_week2" }] : [];
    await serial(() => enqueue(steps));
  } catch (error) {
    warn("Could not check usage steps at start.", error);
  }
}

export interface UsageConsentView {
  /** False outside the desktop app, where nothing is ever sent. */
  available: boolean;
  answered: boolean;
  consent: boolean;
  consentAt: string | null;
}

function view(state: { consent: boolean | null; consentAt: Date | null }): UsageConsentView {
  return {
    available: isDesktopApp(),
    answered: state.consent !== null,
    consent: state.consent === true,
    consentAt: state.consentAt ? state.consentAt.toISOString() : null,
  };
}

export async function getUsageConsent(): Promise<UsageConsentView> {
  const state = await store.read();
  // A "yes" ticked in the desktop first-run window is picked up here.
  if (state.consent === true) void serial(() => enqueue([])).catch((error) => warn("Could not queue a usage step.", error));
  return view(state);
}

/**
 * Saves the user's answer. Yes sends "installed"; no drops anything still waiting. Switching on
 * (from unanswered or no) makes a fresh random id, so steps sent before cannot be linked to it.
 */
export async function setUsageConsent(consent: boolean): Promise<UsageConsentView> {
  const before = await store.read();
  let state = await store.setConsent(consent, clock());
  if (consent && before.consent !== true) {
    await serial(async () => clearQueue());
    state = await store.rotateId(newTelemetryId());
  }
  if (consent) {
    void serial(() => enqueue([])).catch((error) => warn("Could not queue a usage step.", error));
  } else {
    await serial(async () => clearQueue());
  }
  return view(state);
}
