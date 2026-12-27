/**
 * Which brand's videos may go to which social channel (Owner's decision, 1 Dec 2026, about 11:45pm):
 * - "Shiok Gadgets SG" product reels and hooks go to TikTok ONLY. Never to Instagram.
 * - "NEXUS" reels go to Instagram, as now.
 * A brand that is not listed may go nowhere (fails closed). Pure: no server imports.
 *
 * Checked in three places, so a Shiok Gadgets reel can never reach Instagram: when Instagram slots
 * are planned from the library, when a day of Instagram posts is approved, and inside the Instagram
 * publish tool itself (the last step every Instagram post passes through).
 */

export const BRANDS = { NEXUS: "NEXUS", SHIOK: "Shiok Gadgets SG" } as const;
export type Brand = (typeof BRANDS)[keyof typeof BRANDS];
export type Channel = "instagram" | "tiktok";

export const BRAND_CHANNELS: Record<Brand, readonly Channel[]> = {
  [BRANDS.NEXUS]: ["instagram"],
  [BRANDS.SHIOK]: ["tiktok"],
};

export function isBrand(value: unknown): value is Brand {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BRAND_CHANNELS, value);
}

/** True only when this brand may post to this channel. Unknown brands may post nowhere. */
export function mayPost(brand: unknown, channel: Channel): boolean {
  return isBrand(brand) && BRAND_CHANNELS[brand].includes(channel);
}

/** Brands allowed on a channel (for filtering library videos). */
export function brandsFor(channel: Channel): Brand[] {
  return (Object.keys(BRAND_CHANNELS) as Brand[]).filter((b) => BRAND_CHANNELS[b].includes(channel));
}

/**
 * A video's brand from its file or folder name. Any part of the path that mentions Shiok Gadgets
 * (or Ravi's PRODUCT-BRIEFS / product video folders) makes it a Shiok Gadgets video. Everything else
 * is NEXUS, as all reels were before this rule.
 */
export function brandFromPath(p: string | null | undefined): Brand {
  const text = String(p || "").toLowerCase().replace(/\\/g, "/");
  if (/shiok|product-briefs|product-videos|shiok-gadgets/.test(text)) return BRANDS.SHIOK;
  return BRANDS.NEXUS;
}

/** The brand to use: the stored tag wins; a Shiok path always counts as Shiok, whatever the tag says. */
export function resolveBrand(storedBrand: string | null | undefined, filePath: string | null | undefined): Brand {
  if (brandFromPath(filePath) === BRANDS.SHIOK) return BRANDS.SHIOK;
  return isBrand(storedBrand) ? storedBrand : brandFromPath(filePath);
}

export const INSTAGRAM_BLOCKED = "This video belongs to Shiok Gadgets SG, which posts to TikTok only. It can never be posted to Instagram.";
