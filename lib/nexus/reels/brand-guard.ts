import { prisma } from "../../prisma";
import { INSTAGRAM_BLOCKED, mayPost, resolveBrand, type Brand, type Channel } from "./brand-routing";

/**
 * The brand of a video file NEXUS is about to post: the library tag (and the original upload name)
 * when the file is in the reels library, else its path. Shiok Gadgets SG never goes to Instagram.
 */
export async function brandOfFile(filePath: string): Promise<Brand> {
  const item = await prisma.reelLibraryItem.findFirst({ where: { filePath }, select: { brand: true, originalName: true } }).catch(() => null);
  return item ? resolveBrand(item.brand, `${item.originalName}/${filePath}`) : resolveBrand(null, filePath);
}

/** Null when every file or link may go to this channel; otherwise the plain reason it may not. */
export async function channelBlockReason(channel: Channel, paths: Array<string | null | undefined>): Promise<string | null> {
  for (const p of paths) {
    if (!p) continue;
    const brand = await brandOfFile(p);
    if (!mayPost(brand, channel)) return channel === "instagram" ? INSTAGRAM_BLOCKED : `${brand} videos may not be posted to ${channel}.`;
  }
  return null;
}
