import fsp from "node:fs/promises";
import path from "node:path";
import { prisma } from "../../prisma";
import { reelsRoot, streamVideoFile } from "./library";
import { brandFromPath, mayPost, resolveBrand } from "./brand-routing";
import { errorString } from "@/lib/error-details";

/**
 * The Second Brain reels library: every video the user uploads, in one place.
 * NEXUS decides where each one goes (see pickLibraryVideo). NEXUS keeps its own
 * copy under Videos/NEXUS Reels/library; the user's original files are never touched.
 */

/** Statuses that count as "this account has (or will have) posted this video". */
export const USED_STATUSES = ["PLANNED", "APPROVED", "PUBLISHING", "PUBLISHED"];
const MAX_TITLE = 120;
const MAX_CAPTION = 2200;

export function libraryFolder(): string {
  return path.join(reelsRoot(), "library");
}

export function isLibraryFile(filePath: string): boolean {
  const norm = (p: string) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
  const rel = path.relative(norm(libraryFolder()), norm(filePath));
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export interface NewLibraryItem {
  workspaceId: string;
  originalName: string;
  expectedSize: number;
  title: string;
  caption?: string | null;
  series?: string | null;
  episode?: number | null;
  onHold?: boolean;
  body: ReadableStream<Uint8Array>;
}

export async function findDuplicate(workspaceId: string, originalName: string, sizeBytes: number) {
  return prisma.reelLibraryItem.findUnique({ where: { workspaceId_originalName_sizeBytes: { workspaceId, originalName, sizeBytes } } });
}

/** Saves an uploaded video into the library. Re-uploading the same file (same path and size) is a no-op. */
export async function addLibraryItem(item: NewLibraryItem): Promise<{ id: string; duplicate: boolean }> {
  const existing = await findDuplicate(item.workspaceId, item.originalName, item.expectedSize);
  if (existing) {
    await item.body.cancel().catch(() => undefined);
    return { id: existing.id, duplicate: true };
  }
  const folder = path.join(libraryFolder(), item.workspaceId);
  const fileName = item.originalName.split("/").pop() || "reel.mp4";
  const saved = await streamVideoFile(folder, fileName, item.body);
  if (saved.sizeBytes !== item.expectedSize) {
    await fsp.rm(saved.filePath, { force: true });
    throw new Error("The video did not arrive complete. Try the upload again.");
  }
  try {
    const row = await prisma.reelLibraryItem.create({
      data: {
        workspaceId: item.workspaceId,
        filePath: saved.filePath,
        originalName: item.originalName,
        sizeBytes: saved.sizeBytes,
        title: item.title.slice(0, MAX_TITLE) || fileName,
        caption: item.caption?.trim().slice(0, MAX_CAPTION) || null,
        series: item.series || null,
        episode: item.episode ?? null,
        onHold: Boolean(item.onHold),
        // Shiok Gadgets SG videos (by folder or name) are tagged so they can never go to Instagram.
        brand: brandFromPath(item.originalName),
      },
    });
    return { id: row.id, duplicate: false };
  } catch (err) {
    await fsp.rm(saved.filePath, { force: true });
    if (errorString(err, "code") === "P2002") {
      const again = await findDuplicate(item.workspaceId, item.originalName, item.expectedSize);
      if (again) return { id: again.id, duplicate: true };
    }
    throw err;
  }
}

/** Library order: each series by episode, then videos outside a series by upload time. */
function libraryOrder<T extends { series: string | null; episode: number | null; createdAt: Date }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aSeries = a.episode !== null ? 0 : 1;
    const bSeries = b.episode !== null ? 0 : 1;
    if (aSeries !== bSeries) return aSeries - bSeries;
    if (a.episode !== null && b.episode !== null) {
      return (a.series || "").localeCompare(b.series || "") || a.episode - b.episode;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

export interface PickContext {
  /** Videos already in the lead account's normal slots on this date. */
  takenOnDate: Set<string>;
  /** The slot's date ("YYYY-MM-DD") and when it posts. */
  date: string;
  runAt: Date;
  /** The account that posts new videos (the one with the most normal slots); other accounts reuse its videos. */
  lead: string;
}

/**
 * Chooses the library video for one slot.
 * Lead account (posts new videos):
 * - normal slots: series episodes in order (a held episode waits until released), then other videos
 *   by upload time; each video once;
 * - trial slots: videos outside a series it has not posted.
 * Every other account reuses the lead's videos from the same day: each slot takes the most recent
 * lead video that goes out before it and that this account has not posted yet (trial or normal).
 */
export async function pickLibraryVideo(
  workspaceId: string,
  account: string,
  trial: boolean,
  ctx: PickContext
): Promise<{ filePath: string; caption: string | null } | null> {
  // Instagram slots only ever get videos whose brand may post to Instagram (never Shiok Gadgets SG).
  const items = (await prisma.reelLibraryItem.findMany({ where: { workspaceId, onHold: false } })).filter((i) =>
    mayPost(resolveBrand(i.brand, `${i.originalName}/${i.filePath}`), "instagram")
  );
  if (items.length === 0) return null;
  const used = new Set(
    (
      await prisma.scheduledPost.findMany({
        where: { workspaceId, account, status: { in: USED_STATUSES }, filePath: { not: null } },
        select: { filePath: true },
      })
    ).map((p) => p.filePath as string)
  );

  if (account !== ctx.lead) {
    const byPath = new Map(items.map((i) => [i.filePath, i]));
    const leadPosts = await prisma.scheduledPost.findMany({
      where: { workspaceId, account: ctx.lead, date: ctx.date, status: { in: USED_STATUSES }, filePath: { not: null }, runAt: { lt: ctx.runAt } },
      orderBy: { runAt: "desc" },
      select: { filePath: true },
    });
    const reuse = leadPosts.map((p) => byPath.get(p.filePath as string)).find((i) => i && !used.has(i.filePath));
    return reuse ? { filePath: reuse.filePath, caption: reuse.caption } : null;
  }

  const fresh = libraryOrder(items).filter((i) => !used.has(i.filePath));
  if (!trial) {
    // The next episode of each series; it may not be skipped, only waited for.
    const nextBySeries = new Map<string, (typeof fresh)[number]>();
    for (const item of fresh) {
      if (item.episode === null) continue;
      const key = item.series || "";
      if (!nextBySeries.has(key)) nextBySeries.set(key, item);
    }
    for (const next of nextBySeries.values()) {
      if (!ctx.takenOnDate.has(next.filePath)) return { filePath: next.filePath, caption: next.caption };
    }
  }
  const single = fresh.find((i) => i.episode === null && !ctx.takenOnDate.has(i.filePath));
  return single ? { filePath: single.filePath, caption: single.caption } : null;
}

export interface LibraryView {
  id: string;
  title: string;
  originalName: string;
  sizeBytes: number;
  series: string | null;
  episode: number | null;
  onHold: boolean;
  caption: string | null;
  createdAt: string;
  uses: Array<{ account: string; date: string; time: string; status: string; trial: boolean }>;
}

export async function listLibrary(workspaceId: string): Promise<LibraryView[]> {
  const items = libraryOrder(await prisma.reelLibraryItem.findMany({ where: { workspaceId } }));
  const posts = await prisma.scheduledPost.findMany({
    where: { workspaceId, filePath: { in: items.map((i) => i.filePath) } },
    orderBy: [{ date: "asc" }, { time: "asc" }],
  });
  return items.map((i) => ({
    id: i.id,
    title: i.title,
    originalName: i.originalName,
    sizeBytes: i.sizeBytes,
    series: i.series,
    episode: i.episode,
    onHold: i.onHold,
    caption: i.caption,
    createdAt: i.createdAt.toISOString(),
    uses: posts
      .filter((p) => p.filePath === i.filePath)
      .map((p) => ({ account: p.account, date: p.date, time: p.time, status: p.status, trial: p.trial })),
  }));
}

function conflict(message: string) {
  return Object.assign(new Error(message), { statusCode: 409 });
}

/** Holding a video also takes it out of any reel that is planned but not yet approved. */
export async function setHold(workspaceId: string, itemId: string, onHold: boolean): Promise<void> {
  const item = await prisma.reelLibraryItem.findFirst({ where: { id: itemId, workspaceId } });
  if (!item) throw conflict("That video is not in the library.");
  await prisma.reelLibraryItem.update({ where: { id: item.id }, data: { onHold } });
  if (onHold) {
    await prisma.scheduledPost.updateMany({
      where: { workspaceId, filePath: item.filePath, status: "PLANNED" },
      data: { status: "NO_VIDEO", filePath: null, caption: null },
    });
  }
}

export async function updateLibraryCaption(workspaceId: string, itemId: string, caption: string): Promise<void> {
  const res = await prisma.reelLibraryItem.updateMany({
    where: { id: itemId, workspaceId },
    data: { caption: caption.trim().slice(0, MAX_CAPTION) || null },
  });
  if (res.count !== 1) throw conflict("That video is not in the library.");
  const item = await prisma.reelLibraryItem.findUniqueOrThrow({ where: { id: itemId } });
  // Reels not approved yet pick up the new caption.
  await prisma.scheduledPost.updateMany({
    where: { workspaceId, filePath: item.filePath, status: "PLANNED" },
    data: { caption: item.caption },
  });
}

/** Removes NEXUS's copy of a video. Not allowed while a post of it is approved or posting. */
export async function removeLibraryItem(workspaceId: string, itemId: string): Promise<void> {
  const item = await prisma.reelLibraryItem.findFirst({ where: { id: itemId, workspaceId } });
  if (!item) throw conflict("That video is not in the library.");
  const active = await prisma.scheduledPost.count({ where: { workspaceId, filePath: item.filePath, status: { in: ["APPROVED", "PUBLISHING"] } } });
  if (active > 0) throw conflict("This video is approved to post. Skip that reel first.");
  await prisma.scheduledPost.updateMany({
    where: { workspaceId, filePath: item.filePath, status: "PLANNED" },
    data: { status: "NO_VIDEO", filePath: null, caption: null },
  });
  await prisma.reelLibraryItem.delete({ where: { id: item.id } });
  await fsp.rm(item.filePath, { force: true });
}
