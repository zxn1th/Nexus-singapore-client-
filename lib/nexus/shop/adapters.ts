import type { ListingDraft } from "./listing";

/**
 * The shop connector layer. Every adapter only ever makes HIDDEN DRAFT listings; publishing is
 * always the Owner's own tap in the shop, after he has checked the product. No adapter posts,
 * publishes, pays or scrapes.
 *
 * - shopee_mass_upload: WORKS NOW. Writes a filled copy of the Owner's own Shopee Mass Upload
 *   template. He uploads it himself in Seller Centre > My Products > Mass Upload.
 * - shopee_open_platform: interface only. Shopee's Open Platform needs a seller profile, which
 *   Shopee only gives to Managed or Mall Sellers, or shops with 30 or more orders in the last
 *   30 days. It unlocks at 30 orders a month.
 * - shopify: interface only, for later.
 */

export type ShopAdapterKey = "shopee_mass_upload" | "shopee_open_platform" | "shopify";

export interface ShopAvailability {
  available: boolean;
  reason: string;
}

export interface DraftListingsResult {
  /** What the Owner must do next, in plain words. */
  nextStep: string;
  files?: string[];
}

export interface ShopAdapter {
  key: ShopAdapterKey;
  name: string;
  kind: "file" | "api";
  availability(): ShopAvailability;
  /** Makes hidden drafts only. Never publishes. */
  createDraftListings(drafts: ListingDraft[]): Promise<DraftListingsResult>;
}

export class ShopNotAvailableError extends Error {
  statusCode = 409;
}

export const SHOPEE_API_LOCKED =
  "Shopee's Open Platform is locked for this shop. Shopee only allows Managed Sellers, Mall Sellers, or shops with 30 or more orders in the last 30 days. It unlocks at 30 orders a month. Until then, use the Mass Upload file.";

/** Shopee Open Platform: kept as an interface for when the shop qualifies. No calls are made. */
export const shopeeOpenPlatform: ShopAdapter = {
  key: "shopee_open_platform",
  name: "Shopee Open Platform (API)",
  kind: "api",
  availability: () => ({ available: false, reason: SHOPEE_API_LOCKED }),
  createDraftListings: async () => {
    throw new ShopNotAvailableError(SHOPEE_API_LOCKED);
  },
};

/** Shopify: interface only. Not built yet. */
export const shopify: ShopAdapter = {
  key: "shopify",
  name: "Shopify",
  kind: "api",
  availability: () => ({ available: false, reason: "Shopify is not built yet. The plan is Shopee now, Shopify later." }),
  createDraftListings: async () => {
    throw new ShopNotAvailableError("Shopify is not built yet.");
  },
};
