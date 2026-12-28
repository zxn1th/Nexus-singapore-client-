import { z } from "zod";
import fs from "node:fs";
import fsp from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { prisma } from "../../prisma";
import { connectorFetch } from "../connectors/core/http-client";
import { connectorService } from "../connectors/service";
import { errorMessage } from "@/lib/error-message";

/**
 * Cloud posting: the NEXUS cloud (nexusaios.space) posts approved reels at their
 * time, so the PC can be off. Whenever NEXUS runs it hands the next days' approved
 * reels to the cloud (video uploaded once, caption, time, trial flag) and reads
 * back what was posted. A reel handed over (cloudSyncedAt set) is never posted by
 * the PC itself. The Instagram token is sent once when cloud posting is switched
 * on and deleted from the cloud when it is switched off.
 */

const SERVER = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
export const CLOUD_MAX_BYTES = 50 * 1024 * 1024; // the cloud storage plan's per-file limit
export const CLOUD_HORIZON_DAYS = 7; // the cloud accepts reels up to 8 days ahead and holds 30 videos
export const CLOUD_HORIZON_MS = CLOUD_HORIZON_DAYS * 24 * 3600 * 1000; // how far ahead reels are approved and handed over
const BATCH = 100;
const PULL_EVERY_MS = 10 * 60 * 1000;
const lastPull = new Map<string, number>();
const CONTENT_TYPES: Record<string, string> = { ".mp4": "video/mp4", ".mov": "video/quicktime" };

const cloudEnvelope = z.looseObject({ ok: z.boolean(), message: z.string().optional(), error: z.string().optional() });
const cloudPost = z.object({
  localId: z.string(),
  status: z.enum(["QUEUED", "CONTAINER", "PUBLISHING", "PUBLISHED", "FAILED", "MISSED", "CANCELLED"]),
  permalink: z.string().nullish().transform((value) => value ?? null),
  error: z.string().nullish().transform((value) => value ?? null),
  publishedAt: z.string().nullish().transform((value) => value ?? null),
});
const cloudPosts = z.object({ posts: z.array(cloudPost).optional() });
const cloudAccount = z.object({ username: z.string() });
const uploadLink = z.object({ path: z.string(), exists: z.boolean().optional(), uploadUrl: z.string().optional() });
type CloudPostView = z.infer<typeof cloudPost>;

/** Test hook: replaces the HTTP client (the tests use a fake cloud). */
let fetchImpl: typeof connectorFetch = connectorFetch;
export function setCloudFetchForTests(fn: typeof connectorFetch | null): void {
  fetchImpl = fn || connectorFetch;
}

function device() {
  const deviceId = process.env.NEXUS_DEVICE_ID;
  if (!deviceId) throw new Error("Cloud posting needs the NEXUS desktop app with an active license or trial.");
  return { deviceId, key: process.env.NEXUS_LICENSE_KEY || undefined };
}

/** One POST to the NEXUS cloud with this device's identity; shared with the cloud brief. */
export async function cloudCall(route: string, body: Record<string, unknown>, timeoutMs = 30000): Promise<Record<string, unknown>> {
  return call(route, body, timeoutMs);
}

async function call(route: string, body: Record<string, unknown>, timeoutMs = 30000): Promise<Record<string, unknown>> {
  const res = await fetchImpl(`${SERVER}/api/cloud/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...device(), ...body }),
    timeoutMs,
    maxRetries: 1,
  });
  const data = cloudEnvelope.safeParse(await res.json().catch(() => null)).data;
  if (!res.ok || !data?.ok) {
    throw Object.assign(new Error(data?.message || `NEXUS cloud refused the request (${data?.error || `HTTP ${res.status}`}).`), {
      cloudError: data?.error || null,
    });
  }
  return data;
}

/**
 * Switches cloud posting on: hands every connected Instagram account's token to the cloud
 * (encrypted there) and records the setting. "Connect Instagram" gives one token per account
 * (IGAA...); a pasted Meta system-user token (EAA...) can cover several accounts.
 */
export async function enableCloudPosting(workspaceId: string, userId: string): Promise<{ accounts: string[] }> {
  const connections = await prisma.connectorConnection.findMany({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "instagram" } },
    orderBy: { connectedAt: "asc" },
  });
  if (connections.length === 0) throw new Error("Connect Instagram first.");
  const credentials: string[] = [];
  for (const conn of connections) {
    const creds = await connectorService.getDecryptedCredentials(conn.id);
    let credential = String(creds.apiKey || creds.token || creds.accessToken || "").trim();
    // "Connect Instagram" keeps the shared account ids next to the token; the cloud wants them inline.
    if (Array.isArray(creds.accountIds) && creds.accountIds.length > 0 && !credential.includes("|")) {
      credential = [credential, ...creds.accountIds.map(String)].join("|");
    }
    if (/^(EAA|IG)[A-Za-z0-9_|,\s-]+$/.test(credential)) credentials.push(credential);
  }
  if (credentials.length === 0) throw new Error("None of the connected Instagram accounts has a token the cloud can use. Reconnect Instagram.");
  const res = await call("token", { credentials, credential: credentials[0] });
  await prisma.reelSettings.upsert({
    where: { workspaceId },
    create: { workspaceId, cloudPosting: true, autoApprove: true, autoApproveBy: userId },
    update: { cloudPosting: true, autoApprove: true, autoApproveBy: userId },
  });
  // The daily brief moves to the cloud with the reels (when it is switched on and goes to Telegram).
  const { syncBriefToCloud } = await import("../brief/cloud");
  await syncBriefToCloud(workspaceId);
  const accounts = Array.isArray(res.accounts) ? res.accounts.flatMap((account) => {
    const parsed = cloudAccount.safeParse(account);
    return parsed.success ? [parsed.data.username] : [];
  }) : [];
  return { accounts };
}

/** Switches cloud posting off: the cloud deletes the token, cancels queued reels and their videos; the PC posts again. */
export async function disableCloudPosting(workspaceId: string): Promise<void> {
  await call("token", { remove: true });
  await prisma.reelSettings.updateMany({ where: { workspaceId }, data: { cloudPosting: false } });
  const { syncBriefToCloud } = await import("../brief/cloud");
  await syncBriefToCloud(workspaceId); // cloud posting off: the brief comes from this PC again
  await prisma.scheduledPost.updateMany({
    where: { workspaceId, cloudSyncedAt: { not: null }, status: { in: ["APPROVED"] } },
    data: { cloudSyncedAt: null },
  });
  await prisma.cloudMedia.deleteMany({});
}

async function sha256Of(filePath: string): Promise<string> {
  const hash = crypto.createHash("sha256");
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(filePath).on("data", (c) => hash.update(c)).on("end", () => resolve()).on("error", reject);
  });
  return hash.digest("hex");
}

/** Uploads a video to the cloud once (the cloud recognises a file it already has) and returns its cloud path. */
async function ensureUploaded(filePath: string): Promise<string> {
  const known = await prisma.cloudMedia.findUnique({ where: { filePath } });
  if (known) return known.cloudPath;
  const stat = await fsp.stat(filePath);
  if (stat.size > CLOUD_MAX_BYTES) throw new Error("Over 50 MB, too big for cloud posting; re-export it smaller.");
  const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()];
  if (!contentType) throw new Error("Only MP4 or MOV videos can be posted from the cloud.");
  const sha256 = await sha256Of(filePath);
  const link = uploadLink.parse(await call("upload-url", { contentType, size: stat.size, sha256 }));
  if (!link.exists) {
    if (!link.uploadUrl) throw new Error("The NEXUS cloud did not return an upload URL.");
    const put = await fetchImpl(link.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: await fsp.readFile(filePath),
      timeoutMs: 5 * 60 * 1000,
      maxRetries: 0,
    });
    if (!put.ok) throw new Error(`Uploading the video to the NEXUS cloud failed (HTTP ${put.status}).`);
  }
  await prisma.cloudMedia.upsert({
    where: { filePath },
    create: { filePath, sha256, cloudPath: link.path, sizeBytes: stat.size },
    update: { sha256, cloudPath: link.path, sizeBytes: stat.size },
  });
  return link.path;
}

/** The caption exactly as approved (with the call-to-action line), from the approval record. */
async function approvedCaption(pendingActionId: string | null, fallback: string | null): Promise<string> {
  if (!pendingActionId) return fallback || "";
  const action = await prisma.pendingAction.findUnique({ where: { id: pendingActionId } });
  try {
    return String(JSON.parse(action?.inputJson || "{}").caption ?? fallback ?? "");
  } catch {
    return fallback || "";
  }
}

function applyCloudStatuses(views: CloudPostView[]) {
  return Promise.all(
    views.map(async (v) => {
      const post = await prisma.scheduledPost.findUnique({ where: { id: v.localId } });
      if (!post || !post.cloudSyncedAt) return;
      const final =
        v.status === "PUBLISHED" ? "PUBLISHED" : v.status === "FAILED" ? "FAILED" : v.status === "MISSED" ? "MISSED" : null;
      if (!final || post.status === final) return;
      if (!["APPROVED", "PUBLISHING"].includes(post.status)) return;
      await prisma.scheduledPost.update({
        where: { id: post.id },
        data: { status: final, permalink: v.permalink, errorMessage: final === "PUBLISHED" ? null : v.error || "The NEXUS cloud could not post it." },
      });
      if (post.pendingActionId) {
        await prisma.pendingAction.updateMany({
          where: { id: post.pendingActionId, status: "APPROVED" },
          data: {
            status: final === "PUBLISHED" ? "EXECUTED" : final === "FAILED" ? "FAILED" : "EXPIRED",
            executedAt: v.publishedAt ? new Date(v.publishedAt) : new Date(),
            resultJson: JSON.stringify({ via: "NEXUS cloud", permalink: v.permalink }),
            errorMessage: final === "PUBLISHED" ? null : v.error,
          },
        });
      }
    })
  );
}

/**
 * Hands approved, not-yet-handed-over reels of the next days to the cloud,
 * cancels skipped ones there, and copies back what the cloud posted.
 * Returns the number of reels handed over.
 */
export async function syncToCloud(workspaceId: string, now = new Date()): Promise<{ handedOver: number; problems: string[] }> {
  const settings = await prisma.reelSettings.findUnique({ where: { workspaceId } });
  if (!settings?.cloudPosting) return { handedOver: 0, problems: [] };

  const problems: string[] = [];
  const pending = await prisma.scheduledPost.findMany({
    where: {
      workspaceId,
      status: "APPROVED",
      cloudSyncedAt: null,
      runAt: { gt: now, lte: new Date(now.getTime() + CLOUD_HORIZON_MS) },
      filePath: { not: null },
    },
    orderBy: { runAt: "asc" },
  });
  const upsert: Array<Record<string, unknown>> = [];
  for (const post of pending) {
    try {
      const mediaPath = await ensureUploaded(post.filePath as string);
      upsert.push({
        localId: post.id,
        account: post.account,
        runAt: post.runAt.toISOString(),
        trial: post.trial,
        caption: await approvedCaption(post.pendingActionId, post.caption),
        mediaPath,
      });
    } catch (err) {
      // Left to the PC: it posts the reel itself if it is running at that time.
      problems.push(`${post.date} ${post.time} @${post.account}: ${errorMessage(err, "") || err}`);
      await prisma.scheduledPost.update({ where: { id: post.id }, data: { errorMessage: `Not in the cloud: ${errorMessage(err, "") || err}` } });
    }
  }

  const skipped = await prisma.scheduledPost.findMany({
    where: { workspaceId, status: "SKIPPED", cloudSyncedAt: { not: null } },
    select: { id: true },
  });
  const cancel = skipped.map((p) => p.id);
  // Nothing to hand over or cancel: only ask the cloud for news every few minutes.
  const last = lastPull.get(workspaceId) || 0;
  if (upsert.length === 0 && cancel.length === 0 && now.getTime() - last < PULL_EVERY_MS) return { handedOver: 0, problems };
  lastPull.set(workspaceId, now.getTime());

  let handedOver = 0;
  let views: CloudPostView[] = [];
  for (let i = 0; i < Math.max(upsert.length, 1); i += BATCH) {
    const batch = upsert.slice(i, i + BATCH);
    const res = await call("posts", { upsert: batch, cancel: i === 0 ? cancel : [] });
    views = cloudPosts.parse(res).posts ?? [];
    const accepted = new Set(views.filter((v) => v.status !== "CANCELLED").map((v) => v.localId));
    const ids = batch.map((b) => String(b.localId)).filter((id) => accepted.has(id));
    if (ids.length > 0) {
      await prisma.scheduledPost.updateMany({ where: { id: { in: ids } }, data: { cloudSyncedAt: new Date(), errorMessage: null } });
      handedOver += ids.length;
    }
  }
  if (cancel.length > 0) await prisma.scheduledPost.updateMany({ where: { id: { in: cancel } }, data: { cloudSyncedAt: null } });
  await applyCloudStatuses(views);
  return { handedOver, problems };
}

/** Runs syncToCloud for every workspace with cloud posting on; failures are logged, never thrown. */
export async function syncAllToCloud(now = new Date()): Promise<void> {
  const workspaces = await prisma.reelSettings.findMany({ where: { cloudPosting: true }, select: { workspaceId: true } });
  for (const { workspaceId } of workspaces) {
    try {
      const { problems } = await syncToCloud(workspaceId, now);
      for (const p of problems) console.warn(`[NEXUS Reels] Cloud: ${p}`);
    } catch (err) {
      console.warn(`[NEXUS Reels] Cloud sync failed (will retry): ${errorMessage(err, "") || err}`);
    }
  }
}
