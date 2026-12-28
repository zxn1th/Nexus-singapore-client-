import { z } from "zod";
import path from "node:path";
import { prisma } from "../../prisma";
import { brandFromPath, mayPost } from "./brand-routing";
import { channelBlockReason } from "./brand-guard";
import { connectionService } from "../../ai/connection.service";
import { connectorService } from "../connectors/service";
import { listQueued, markPosted, isInsideReelsRoot, normaliseAccount } from "./library";
import { isLibraryFile, pickLibraryVideo } from "./reel-library";
import { CLOUD_HORIZON_DAYS, CLOUD_HORIZON_MS, syncAllToCloud } from "./cloud";
import { errorMessage } from "@/lib/error-message";
import { errorString } from "@/lib/error-details";

/**
 * Daily reel schedule. Each enabled PostingSlot gets one ScheduledPost per day
 * with the next queued video and a caption. Nothing is posted until the user
 * approves the day; approved posts are published at their time while NEXUS is
 * running. Posts that were not published on their own day are marked MISSED.
 */

const TZ_OFFSET_MINUTES = 8 * 60; // Asia/Singapore, no daylight saving
const TICK_MS = 60 * 1000;
const ACTIVE_STATUSES = ["PLANNED", "APPROVED", "PUBLISHING"];
const USED_STATUSES = [...ACTIVE_STATUSES, "PUBLISHED"];
const MAX_CAPTION = 2200;
const LATE_APPROVAL_GRACE_MS = 30 * 60 * 1000; // approving a reel this late still posts it
const LATE_PUBLISH_LIMIT_MS = 2 * 3600 * 1000; // NEXUS closed or asleep longer than this: the reel is missed, not posted late
const AUTO_APPROVE_AHEAD_MS = 60 * 60 * 1000; // automatic posting approves each reel an hour before its time
/** Added under every caption until the workspace sets its own line (Approvals > Reels). Empty: each NEXUS user writes their own. */
export const DEFAULT_CAPTION_FOOTER = "";

export function localDate(now = new Date()): string {
  return new Date(now.getTime() + TZ_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function runAtFor(date: string, time: string): Date {
  const [h, m] = time.split(":").map(Number);
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, m) - TZ_OFFSET_MINUTES * 60000);
}

export function validTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

async function writeCaption(workspaceId: string, account: string, fileName: string, trial: boolean): Promise<string | null> {
  try {
    const runtime = await connectionService.resolveActiveProvider(workspaceId);
    // The built-in template engine is not a real model; leave the caption for the user instead.
    if (String(runtime.providerType).toUpperCase() === "DETERMINISTIC") return null;
    const topic = path.basename(fileName, path.extname(fileName)).replace(/[_\-]+/g, " ").trim();
    const res = await runtime.adapter.generate(
      [
        {
          role: "system",
          content:
            "You write Instagram Reel captions. Reply with the caption only: a strong first line, one or two short lines, a question or call to action, then 3 to 6 relevant hashtags. No quotes, no emojis unless natural, under 600 characters. Never invent facts, prices or results.",
        },
        {
          role: "user",
          content: `Account: @${account}${trial ? " (trial reel for new viewers)" : ""}\nVideo title: ${topic}\nWrite the caption.`,
        },
      ],
      { model: runtime.model, maxTokens: 400, temperature: 0.7, timeoutMs: 60000 },
      runtime.config
    );
    const text = String(res.text || "").trim().replace(/^["']|["']$/g, "");
    return text ? text.slice(0, MAX_CAPTION) : null;
  } catch (err) {
    console.warn(`[NEXUS Reels] Caption not written for ${fileName}: ${errorMessage(err, "") || err}`);
    return null;
  }
}

/** One planning run at a time per workspace (the page and the scheduler tick both plan). */
const planLocks = new Map<string, Promise<unknown>>();

/**
 * Creates the day's ScheduledPosts for enabled slots that have none yet.
 * Each slot takes the next video from its account's own queue folder, or else
 * from the Second Brain reels library (see pickLibraryVideo). Slots whose time
 * has already passed are left alone, so a late video goes to the next slot
 * instead of being posted at the wrong time.
 */
export function planDay(workspaceId: string, date: string, now = new Date()): Promise<number> {
  const previous = planLocks.get(workspaceId) || Promise.resolve();
  const run = previous.catch(() => undefined).then(() => planDayNow(workspaceId, date, now));
  planLocks.set(workspaceId, run);
  void run.finally(() => {
    if (planLocks.get(workspaceId) === run) planLocks.delete(workspaceId);
  }).catch(() => undefined);
  return run;
}

/** The account that posts new videos: the one with the most normal slots (ties by name). */
export function leadAccount(slots: Array<{ account: string; trial: boolean }>): string {
  const normal = new Map<string, number>();
  for (const s of slots) normal.set(s.account, (normal.get(s.account) || 0) + (s.trial ? 0 : 1));
  return [...normal.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || "";
}

/** Slot order within a day: by time, the lead account first at the same time. */
function orderSlots<T extends { time: string; account: string }>(slots: T[], lead: string): T[] {
  return [...slots].sort((a, b) => a.time.localeCompare(b.time) || Number(b.account === lead) - Number(a.account === lead) || a.account.localeCompare(b.account));
}

async function planDayNow(workspaceId: string, date: string, now: Date): Promise<number> {
  const enabled = await prisma.postingSlot.findMany({ where: { workspaceId, enabled: true } });
  if (enabled.length === 0) return 0;
  const lead = leadAccount(enabled);
  const slots = orderSlots(enabled, lead);
  const existing = await prisma.scheduledPost.findMany({ where: { workspaceId, date }, select: { id: true, slotId: true, status: true, filePath: true, account: true } });
  // A slot that had no video earlier is filled once a video arrives.
  const waitingForVideo = new Map(existing.filter((p) => p.status === "NO_VIDEO").map((p) => [p.slotId, p.id]));
  const planned = new Set(existing.filter((p) => p.status !== "NO_VIDEO").map((p) => p.slotId));
  const takenOnDate = new Set(
    existing.filter((p) => p.filePath && p.account === lead && USED_STATUSES.includes(p.status)).map((p) => p.filePath as string)
  );
  const inUse = new Set(
    (await prisma.scheduledPost.findMany({ where: { workspaceId, status: { in: ACTIVE_STATUSES } }, select: { filePath: true } }))
      .map((p) => p.filePath)
      .filter(Boolean) as string[]
  );

  let created = 0;
  for (const slot of slots) {
    if (planned.has(slot.id) || runAtFor(date, slot.time) <= now) continue;
    const queue = (await listQueued(slot.account, slot.trial)).filter((r) => !inUse.has(r.filePath) && !r.tooLargeForInstagram && mayPost(brandFromPath(r.filePath), "instagram"));
    const video = queue[0]
      ? { filePath: queue[0].filePath, caption: queue[0].caption }
      : await pickLibraryVideo(workspaceId, slot.account, slot.trial, { takenOnDate, date, runAt: runAtFor(date, slot.time), lead });
    const emptyPostId = waitingForVideo.get(slot.id);
    if (emptyPostId && !video) continue;
    if (video) {
      inUse.add(video.filePath);
      if (slot.account === lead) takenOnDate.add(video.filePath);
    }
    // AI captions are written later by the scheduler tick (the model can take minutes).
    const caption = video?.caption ?? null;
    if (emptyPostId && video) {
      await prisma.scheduledPost.updateMany({
        where: { id: emptyPostId, status: "NO_VIDEO" },
        data: { filePath: video.filePath, caption, status: "PLANNED" },
      });
      created += 1;
      continue;
    }
    try {
      await prisma.scheduledPost.create({
        data: {
          workspaceId,
          slotId: slot.id,
          account: slot.account,
          date,
          time: slot.time,
          runAt: runAtFor(date, slot.time),
          trial: slot.trial,
          filePath: video?.filePath ?? null,
          caption,
          status: video ? "PLANNED" : "NO_VIDEO",
        },
      });
      created += 1;
    } catch (err) {
      // Planned at the same moment elsewhere; the other one won.
      if (errorString(err, "code") !== "P2002") throw err;
    }
  }
  return created;
}

const captionTried = new Set<string>();

/** Writes AI captions for planned reels that have none (each post is tried once per run of NEXUS). */
export async function fillCaptions(workspaceId: string, dates: string[]): Promise<number> {
  const posts = await prisma.scheduledPost.findMany({
    where: { workspaceId, date: { in: dates }, status: "PLANNED", caption: null },
    orderBy: { runAt: "asc" },
  });
  let written = 0;
  for (const post of posts) {
    if (!post.filePath || captionTried.has(post.id)) continue;
    captionTried.add(post.id);
    const caption = await writeCaption(workspaceId, post.account, path.basename(post.filePath), post.trial);
    if (!caption) continue;
    const res = await prisma.scheduledPost.updateMany({ where: { id: post.id, status: "PLANNED", caption: null }, data: { caption } });
    written += res.count;
  }
  return written;
}

const reelAccounts = z.object({ accounts: z.array(z.object({ username: z.string().optional() })).optional() });
const reelPublishResult = z.object({ permalink: z.string().nullish() });

async function instagramConnectionFor(workspaceId: string, account: string) {
  const connections = await prisma.connectorConnection.findMany({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "instagram" } },
  });
  const wanted = normaliseAccount(account);
  const listsAccount = (c: (typeof connections)[number]) =>
    (c.accountIdentifier || "")
      .split(",")
      .map((a) => a.trim().toLowerCase().replace(/^@/, ""))
      .includes(wanted);
  // Prefer a connection that knows this account's id (Connect button stores metadata.accounts), so a token that
  // covers several accounts but lost access to one of them is not picked for the others.
  const knowsAccount = (c: (typeof connections)[number]) => {
    try {
      const meta = reelAccounts.safeParse(c.metadata ? JSON.parse(c.metadata) : null).data;
      return Boolean(meta?.accounts?.some((account) => normaliseAccount(account.username ?? "") === wanted));
    } catch {
      return false;
    }
  };
  const newestFirst = [...connections].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return newestFirst.find(knowsAccount) || newestFirst.find(listsAccount);
}

export async function getReelSettings(workspaceId: string) {
  const row = await prisma.reelSettings.findUnique({ where: { workspaceId } });
  return {
    autoApprove: row?.autoApprove ?? false,
    autoApproveBy: row?.autoApproveBy ?? null,
    captionFooter: row?.captionFooter ?? DEFAULT_CAPTION_FOOTER, // null = never set; "" = switched off
  };
}

/** Puts the workspace's call-to-action line into a caption, above a closing block of hashtags. */
export function withFooter(caption: string, footer: string): string {
  const line = footer.trim();
  const text = caption.trim();
  if (!line || text.includes(line)) return text.slice(0, MAX_CAPTION);
  const lines = text ? text.split("\n") : [];
  let tagStart = lines.length;
  while (tagStart > 0 && lines[tagStart - 1].trim().startsWith("#")) tagStart -= 1;
  if (tagStart === 0) tagStart = lines.length; // a caption that is only hashtags keeps them first
  const before = lines.slice(0, tagStart).join("\n").trim();
  const tags = lines.slice(tagStart).join("\n").trim();
  const body = before ? `${before}\n\n${line}` : line;
  return (tags ? `${body}\n${tags}` : body).slice(0, MAX_CAPTION);
}

type PlannedPost = Awaited<ReturnType<typeof prisma.scheduledPost.findMany>>[number];

async function approvePosts(workspaceId: string, posts: PlannedPost[], userId: string, now: Date) {
  const { captionFooter } = await getReelSettings(workspaceId);
  const problems: string[] = [];
  let approved = 0;
  for (const post of posts) {
    if (post.runAt.getTime() + LATE_APPROVAL_GRACE_MS < now.getTime()) {
      problems.push(`${post.time} @${post.account}: time has passed (skip it, the video stays queued)`);
      continue;
    }
    if (!post.filePath || !isInsideReelsRoot(post.filePath)) {
      problems.push(`${post.time} @${post.account}: no video`);
      continue;
    }
    // Brand rule: a Shiok Gadgets SG video is never approved for Instagram; the post is skipped.
    const blocked = await channelBlockReason("instagram", [post.filePath]);
    if (blocked) {
      await prisma.scheduledPost.updateMany({ where: { id: post.id, status: "PLANNED" }, data: { status: "SKIPPED", errorMessage: blocked } });
      problems.push(`${post.time} @${post.account}: ${blocked}`);
      continue;
    }
    const connection = await instagramConnectionFor(workspaceId, post.account);
    if (!connection) {
      problems.push(`${post.time} @${post.account}: Instagram account not connected`);
      continue;
    }
    const caption = withFooter(post.caption || "", captionFooter);
    const input = { account: post.account, type: "REEL", videoFilePath: post.filePath, caption, trial: post.trial };
    const claimed = await prisma.scheduledPost.updateMany({ where: { id: post.id, status: "PLANNED" }, data: { status: "APPROVED" } });
    if (claimed.count !== 1) continue;
    const action = await prisma.pendingAction.create({
      data: {
        workspaceId,
        requestedByUserId: userId,
        connectionId: connection.id,
        connectorKey: "instagram",
        toolKey: "instagram.publish_post",
        toolName: post.trial ? "Publish trial reel" : "Publish reel",
        summary: `${post.trial ? "Trial reel" : "Reel"} on @${post.account} at ${post.date} ${post.time}: ${path.basename(post.filePath)}`,
        inputJson: JSON.stringify(input),
        status: "APPROVED",
        decidedByUserId: userId,
        decidedAt: new Date(),
        expiresAt: new Date(post.runAt.getTime() + 24 * 3600 * 1000),
      },
    });
    await prisma.scheduledPost.update({ where: { id: post.id }, data: { caption, pendingActionId: action.id } });
    approved += 1;
  }
  return { approved, problems };
}

/** The user's one approval for a day: every planned post with a video becomes an approved action for its time. */
export async function approveDay(
  workspaceId: string,
  date: string,
  userId: string,
  now = new Date()
): Promise<{ approved: number; problems: string[] }> {
  const posts = await prisma.scheduledPost.findMany({ where: { workspaceId, date, status: "PLANNED" }, orderBy: { runAt: "asc" } });
  return approvePosts(workspaceId, posts, userId, now);
}

/**
 * Automatic posting: each planned reel is approved an hour before its time, on
 * behalf of the user who switched it on. Until then it can still be edited or skipped.
 */
export async function autoApproveDue(now = new Date()): Promise<number> {
  const settings = await prisma.reelSettings.findMany({ where: { autoApprove: true, autoApproveBy: { not: null } } });
  let approved = 0;
  for (const s of settings) {
    // Cloud posting needs reels approved days ahead, because the PC may be off until then.
    const ahead = s.cloudPosting ? CLOUD_HORIZON_MS : AUTO_APPROVE_AHEAD_MS;
    const posts = await prisma.scheduledPost.findMany({
      where: { workspaceId: s.workspaceId, status: "PLANNED", runAt: { lte: new Date(now.getTime() + ahead) } },
      orderBy: { runAt: "asc" },
    });
    if (posts.length === 0) continue;
    const result = await approvePosts(s.workspaceId, posts, s.autoApproveBy as string, now);
    approved += result.approved;
    for (const problem of result.problems) console.warn(`[NEXUS Reels] Not posted automatically: ${problem}`);
  }
  return approved;
}

/** Changes a reel's caption until it is posted; an approved reel is re-approved with the new caption (and re-sent to the cloud). */
export async function updatePlannedCaption(workspaceId: string, postId: string, caption: string) {
  const post = await prisma.scheduledPost.findFirst({ where: { id: postId, workspaceId, status: { in: ["PLANNED", "APPROVED"] } } });
  if (!post) throw Object.assign(new Error("Only reels that are not posted yet can be edited."), { statusCode: 409 });
  const text = caption.slice(0, MAX_CAPTION);
  if (post.status === "PLANNED") {
    await prisma.scheduledPost.updateMany({ where: { id: post.id, status: "PLANNED" }, data: { caption: text } });
    return;
  }
  const { captionFooter } = await getReelSettings(workspaceId);
  const finalCaption = withFooter(text, captionFooter);
  if (post.pendingActionId) {
    const action = await prisma.pendingAction.findUnique({ where: { id: post.pendingActionId } });
    if (action && action.status === "APPROVED") {
      const input = JSON.parse(action.inputJson);
      await prisma.pendingAction.update({ where: { id: action.id }, data: { inputJson: JSON.stringify({ ...input, caption: finalCaption }) } });
    }
  }
  await prisma.scheduledPost.updateMany({
    where: { id: post.id, status: "APPROVED" },
    data: { caption: finalCaption, cloudSyncedAt: null },
  });
}

export async function skipPost(workspaceId: string, postId: string) {
  const post = await prisma.scheduledPost.findFirst({ where: { id: postId, workspaceId, status: { in: ["PLANNED", "APPROVED", "NO_VIDEO"] } } });
  if (!post) throw Object.assign(new Error("This post can no longer be skipped."), { statusCode: 409 });
  if (post.pendingActionId) {
    await prisma.pendingAction.updateMany({ where: { id: post.pendingActionId, status: "APPROVED" }, data: { status: "REJECTED" } });
  }
  await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "SKIPPED" } });
}

/** Publishes approved posts whose time has come; marks earlier days' leftovers as missed. */
export async function publishDue(now = new Date()): Promise<number> {
  const today = localDate(now);
  await prisma.scheduledPost.updateMany({
    where: { status: { in: ["APPROVED", "PLANNED", "NO_VIDEO"] }, date: { lt: today }, cloudSyncedAt: null },
    data: { status: "MISSED" },
  });

  // NEXUS was closed or asleep at the reel's time: it is missed (the video goes to a later slot), not posted hours late.
  const late = await prisma.scheduledPost.findMany({
    where: { status: { in: ["APPROVED", "PLANNED"] }, runAt: { lt: new Date(now.getTime() - LATE_PUBLISH_LIMIT_MS) }, cloudSyncedAt: null },
    select: { id: true, pendingActionId: true },
  });
  for (const post of late) {
    const res = await prisma.scheduledPost.updateMany({ where: { id: post.id, status: { in: ["APPROVED", "PLANNED"] } }, data: { status: "MISSED" } });
    if (res.count === 1 && post.pendingActionId) {
      await prisma.pendingAction.updateMany({ where: { id: post.pendingActionId, status: "APPROVED" }, data: { status: "EXPIRED" } });
    }
  }

  // Reels handed to the NEXUS cloud are posted there, never here.
  const due = await prisma.scheduledPost.findMany({ where: { status: "APPROVED", runAt: { lte: now }, date: today, cloudSyncedAt: null }, orderBy: { runAt: "asc" } });
  let published = 0;
  for (const post of due) {
    const claimed = await prisma.scheduledPost.updateMany({ where: { id: post.id, status: "APPROVED", cloudSyncedAt: null }, data: { status: "PUBLISHING" } });
    if (claimed.count !== 1 || !post.pendingActionId) continue;
    const action = await prisma.pendingAction.findUnique({ where: { id: post.pendingActionId } });
    const input = action ? JSON.parse(action.inputJson) : null;
    if (!action || action.status !== "APPROVED" || !input?.videoFilePath || !isInsideReelsRoot(input.videoFilePath)) {
      await prisma.scheduledPost.update({ where: { id: post.id }, data: { status: "FAILED", errorMessage: "Approval missing or video outside the reels folder." } });
      continue;
    }
    const result = await connectorService.executeTool({
      workspaceId: post.workspaceId,
      userId: action.decidedByUserId || action.requestedByUserId,
      connectionId: action.connectionId,
      toolKey: action.toolKey,
      input,
      approvedActionId: action.id,
    });
    const data = result.data;
    const permalink = reelPublishResult.safeParse(data).data?.permalink ?? null;
    if (result.success) {
      // Queue-folder videos move to posted/; library videos stay for the other accounts.
      if (!isLibraryFile(input.videoFilePath)) await markPosted(input.videoFilePath).catch(() => undefined);
      published += 1;
    }
    await prisma.pendingAction.update({
      where: { id: action.id },
      data: {
        status: result.success ? "EXECUTED" : "FAILED",
        executedAt: new Date(),
        resultJson: data ? JSON.stringify(data).slice(0, 5000) : null,
        errorMessage: result.success ? null : result.error?.message || "Instagram did not confirm the post.",
      },
    });
    await prisma.scheduledPost.update({
      where: { id: post.id },
      data: {
        status: result.success ? "PUBLISHED" : "FAILED",
        permalink: result.success ? permalink : null,
        errorMessage: result.success ? null : result.error?.message || "Instagram did not confirm the post.",
      },
    });
  }
  return published;
}

let running = false;
export async function tick(now = new Date()): Promise<void> {
  if (running) return;
  running = true;
  try {
    const workspaces = await prisma.postingSlot.findMany({ where: { enabled: true }, distinct: ["workspaceId"], select: { workspaceId: true } });
    const today = localDate(now);
    const cloud = new Set((await prisma.reelSettings.findMany({ where: { cloudPosting: true }, select: { workspaceId: true } })).map((r) => r.workspaceId));
    for (const { workspaceId } of workspaces) {
      // With cloud posting the PC may be off for days, so plan further ahead.
      const dates = Array.from({ length: cloud.has(workspaceId) ? CLOUD_HORIZON_DAYS + 1 : 2 }, (_, i) => addDays(today, i));
      for (const date of dates) await planDay(workspaceId, date, now);
      await fillCaptions(workspaceId, dates);
    }
    await autoApproveDue(now);
    await syncAllToCloud(now);
    await publishDue(now);
  } catch (err) {
    console.error("[NEXUS Reels] Scheduler tick failed:", errorMessage(err, "") || err);
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startReelScheduler(): void {
  if (timer || process.env.NEXUS_REEL_SCHEDULER === "off") return;
  timer = setInterval(() => void tick(), TICK_MS);
  setTimeout(() => void tick(), 15000);
}
