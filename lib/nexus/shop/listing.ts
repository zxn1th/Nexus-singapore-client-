import { BASIS_LABEL, type Basis, type ProductData } from "../product-finder/rules";

/**
 * A hidden draft listing for any shop, built only from a product's research. Every field carries
 * where it came from and, when the Owner must look at it, a plain check note. A value NEXUS does
 * not have (photos, weight, size, stock, category) is left empty, never guessed.
 * Pure: no server imports.
 */

export interface DraftField<T> {
  value: T | null;
  /** Where the value came from, in plain words. */
  source: string;
  /** What the Owner must do before publishing. Null when nothing. */
  check: string | null;
}

export interface ListingDraft {
  productId: string;
  slug: string;
  name: DraftField<string>;
  description: DraftField<string>;
  parentSku: DraftField<string>;
  priceSgd: DraftField<number>;
  stock: DraftField<number>;
  weightKg: DraftField<number>;
  lengthCm: DraftField<number>;
  widthCm: DraftField<number>;
  heightCm: DraftField<number>;
  categoryId: DraftField<string>;
  coverImage: DraftField<string>;
  images: DraftField<string[]>;
  /** Rules that must hold before the Owner publishes (e.g. no health claims). */
  rules: string[];
  /** Words for matching a shop category: name and niche. */
  keywords: string;
}

export const NAME_MIN = 10;
export const NAME_MAX = 120;
export const DESC_MIN = 20;
export const DESC_MAX = 3000;
export const PRICE_MIN = 0.1;
export const PRICE_MAX = 999999;

const empty = <T,>(check: string, source = "Not in the research"): DraftField<T> => ({ value: null, source, check });

function basisWord(b: Basis): string {
  return BASIS_LABEL[b].toLowerCase();
}

/** The draft description: who it is for and the selling angles. All of it is a draft to check. */
export function draftDescription(name: string, d: ProductData): string {
  const parts = [name, ""];
  if (d.audience.length) parts.push("Who it is for:", ...d.audience.map((a) => `- ${a}`), "");
  if (d.angles.length) parts.push("Why people choose it:", ...d.angles.map((a) => `- ${a}`), "");
  return parts.join("\n").trim().slice(0, DESC_MAX);
}

export function listingDraftFor(p: { id: string; slug: string; name: string; niche?: string; data: ProductData }): ListingDraft {
  const d = p.data;
  const name = p.name.trim().slice(0, NAME_MAX);
  const description = draftDescription(name, d);
  const sell = d.margin?.sellPrice;
  const priceOk = sell && sell.value !== null && sell.value >= PRICE_MIN && sell.value <= PRICE_MAX;
  const rules = [
    "Publish only after you have checked a sample yourself.",
    "Use your own photos, or photos the supplier says you may use.",
    ...(d.guardrail ? [d.guardrail] : []),
  ];
  return {
    productId: p.id,
    slug: p.slug,
    name: {
      value: name,
      source: "Product name from the research",
      check: name.length < NAME_MIN ? `Shopee needs ${NAME_MIN} to ${NAME_MAX} characters. Add your brand and model.` : "Add your brand and model to the name (Shopee asks for this).",
    },
    description: {
      value: description.length >= DESC_MIN ? description : null,
      source: "Draft from the research: who it is for (estimate) and the marketing angles (estimate)",
      check: "Draft only. Remove any line you have not checked on your own sample.",
    },
    parentSku: { value: `PF-${p.slug}`.slice(0, 100), source: "A code NEXUS made from the product name", check: null },
    priceSgd: priceOk
      ? {
          value: sell!.value,
          source: `Target selling price from the research (${basisWord(sell!.basis)})`,
          check: sell!.basis === "observed" ? null : "This price is an estimate. Confirm it before you publish.",
        }
      : empty("Price not checked. Enter your selling price."),
    stock: empty("Enter the stock you really have."),
    weightKg: empty("Weigh your sample and enter the weight in kg. Shopee needs it."),
    lengthCm: empty("Measure your sample (cm)."),
    widthCm: empty("Measure your sample (cm)."),
    heightCm: empty("Measure your sample (cm)."),
    categoryId: empty("Pick the category ID in Seller Centre (or leave blank and Shopee will suggest one)."),
    coverImage: empty("Add a cover photo link. Shopee needs a cover photo before the listing can go live."),
    images: empty("Add more photo links if you have them."),
    rules,
    keywords: `${p.name} ${p.niche || ""}`,
  };
}
