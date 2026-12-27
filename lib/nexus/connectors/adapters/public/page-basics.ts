/**
 * The handful of "can people find this business" facts that live in a web page's HTML but are
 * lost when the page is turned into plain text: the description, the share preview, the mobile
 * tag, headings, and contact details that usually sit in the footer.
 *
 * Works on HTML that was already fetched. It makes no request of its own and returns short,
 * tag-free strings only.
 */

export interface PageBasics {
  titleLength: number;
  metaDescription: string | null;
  h1: string[];
  h2: string[];
  language: string | null;
  hasMobileViewport: boolean;
  canonical: string | null;
  blocksSearchEngines: boolean;
  sharePreview: { title: string | null; description: string | null; image: string | null };
  hasBusinessStructuredData: boolean;
  phoneLinks: string[];
  emailLinks: string[];
  imagesWithoutAltText: number;
  footerText: string | null;
}

const MAX_FIELD = 300;
const MAX_FOOTER = 500;
const MAX_HEADINGS = 6;
const MAX_LINKS = 3;
/** Most tags of one kind that are looked at, so a page made of tags alone stays quick. */
const MAX_TAGS = 2000;
/** Only the first part of a page is inspected, so a huge page cannot slow the tool down. */
const MAX_HTML = 1_500_000;

const BUSINESS_SCHEMA_TYPES =
  /"@type"\s*:\s*(\[[^\]]{0,300})?"(LocalBusiness|Organization|Restaurant|Store|Cafe|CafeOrCoffeeShop|Bakery|HairSalon|BeautySalon|Dentist|MedicalClinic|ProfessionalService|AutoRepair|HomeAndConstructionBusiness)"/i;

function decode(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function clean(text: string | null | undefined, max = MAX_FIELD): string | null {
  if (!text) return null;
  const out = decode(text.replace(/<[^<>]*>/g, " ")).replace(/\s+/g, " ").trim();
  return out ? out.slice(0, max) : null;
}

function attribute(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[2] ?? match[3] ?? match[4] ?? "") : null;
}

// Every pattern below stops at the next "<" or at the first missing closing tag, so a broken or
// hostile page is read in one pass instead of being re-scanned from every opening tag.

function tags(html: string, name: string): string[] {
  return (html.match(new RegExp(`<${name}\\b[^<>]*>`, "gi")) || []).slice(0, MAX_TAGS);
}

/** The opening tag and inner HTML of each <name>...</name> block, in page order. */
function blocks(html: string, name: string, limit: number): Array<{ openTag: string; inner: string }> {
  const open = new RegExp(`<${name}\\b[^<>]*>`, "gi");
  const close = new RegExp(`</${name}\\s*>`, "gi");
  const found: Array<{ openTag: string; inner: string }> = [];
  let start: RegExpExecArray | null;
  while (found.length < limit && (start = open.exec(html))) {
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) break;
    found.push({ openTag: start[0], inner: html.slice(open.lastIndex, end.index) });
    open.lastIndex = close.lastIndex;
  }
  return found;
}

/** The page without its <name> blocks. An unclosed block swallows the rest, as it does in a browser. */
function withoutBlocks(html: string, name: string): string {
  const open = new RegExp(`<${name}\\b[^<>]*>`, "gi");
  const close = new RegExp(`</${name}\\s*>`, "gi");
  const kept: string[] = [];
  let position = 0;
  let start: RegExpExecArray | null;
  while ((start = open.exec(html))) {
    kept.push(html.slice(position, start.index));
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) return kept.join(" ");
    position = open.lastIndex = close.lastIndex;
  }
  kept.push(html.slice(position));
  return kept.join(" ");
}

function metaContent(metaTags: string[], key: string): string | null {
  for (const tag of metaTags) {
    const id = (attribute(tag, "name") || attribute(tag, "property") || "").toLowerCase();
    if (id === key) return clean(attribute(tag, "content"));
  }
  return null;
}

function headings(html: string, level: 1 | 2): string[] {
  const found: string[] = [];
  for (const block of blocks(html, `h${level}`, MAX_HEADINGS * 5)) {
    const text = clean(block.inner.slice(0, 2000), 120);
    if (text && found.length < MAX_HEADINGS) found.push(text);
  }
  return found;
}

function linkTargets(html: string, scheme: "tel" | "mailto"): string[] {
  const found = new Set<string>();
  const pattern = new RegExp(`href\\s*=\\s*["']${scheme}:([^"'?]+)`, "gi");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) && found.size < MAX_LINKS) {
    const value = clean(match[1], 80);
    if (value) found.add(value);
  }
  return Array.from(found);
}

export function extractPageBasics(rawHtml: string): PageBasics {
  const html = String(rawHtml || "").slice(0, MAX_HTML);
  const withoutCode = withoutBlocks(withoutBlocks(html, "script"), "style");
  const metaTags = tags(html, "meta");
  const title = clean(blocks(html, "title", 1)[0]?.inner.slice(0, 2000));
  const canonicalTag = tags(html, "link").find((tag) => (attribute(tag, "rel") || "").toLowerCase() === "canonical");
  const footer = blocks(withoutCode, "footer", 1)[0]?.inner.slice(0, 20_000);
  const structuredData = blocks(html, "script", MAX_TAGS)
    .filter((block) => /application\/ld\+json/i.test(block.openTag))
    .map((block) => block.inner)
    .join(" ");

  return {
    titleLength: title ? title.length : 0,
    metaDescription: metaContent(metaTags, "description"),
    h1: headings(withoutCode, 1),
    h2: headings(withoutCode, 2),
    language: clean(attribute(tags(html, "html")[0] || "", "lang"), 20),
    hasMobileViewport: /width\s*=\s*device-width/i.test(
      metaTags.find((tag) => (attribute(tag, "name") || "").toLowerCase() === "viewport") || ""
    ),
    canonical: canonicalTag ? clean(attribute(canonicalTag, "href")) : null,
    blocksSearchEngines: /noindex/i.test(metaContent(metaTags, "robots") || ""),
    sharePreview: {
      title: metaContent(metaTags, "og:title"),
      description: metaContent(metaTags, "og:description"),
      image: metaContent(metaTags, "og:image"),
    },
    hasBusinessStructuredData: BUSINESS_SCHEMA_TYPES.test(structuredData),
    phoneLinks: linkTargets(html, "tel"),
    emailLinks: linkTargets(html, "mailto"),
    imagesWithoutAltText: tags(withoutCode, "img").filter((tag) => !(attribute(tag, "alt") || "").trim()).length,
    footerText: clean(footer, MAX_FOOTER),
  };
}
