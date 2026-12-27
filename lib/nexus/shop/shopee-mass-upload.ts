import { readZip, writeZip, type ZipEntry } from "./zip";
import type { DraftField, ListingDraft } from "./listing";

/**
 * Shopee SG Mass Upload (basic template) export. Works on a copy of the Owner's OWN template,
 * downloaded from Seller Centre > My Products > Mass Function > Mass Upload > Basic Template.
 * Row 2 of that file carries Shopee's own ids for his shop, so NEXUS never builds the file from
 * scratch and never hardcodes a shop id: it copies his file and only adds product rows under
 * Shopee's 6 header rows. Columns are found by Shopee's machine keys in row 1 (e.g.
 * "ps_product_name|1|0"), not by letter, so a moved column still lands right.
 *
 * Values come only from the listing draft (research). A value NEXUS does not have is left blank.
 * Every cell the Owner must look at is highlighted yellow, and a check list file explains each one.
 * NEXUS never uploads: the Owner uploads the file himself.
 */

export const TEMPLATE_SHEET = "Template";
export const CATEGORY_SHEET = "Pre-order DTS Range";
export const MAX_PRODUCTS_PER_FILE = 200;

/** Shopee key (before the first "|") to the listing draft field. Anything not listed stays blank. */
export const COLUMN_MAP: Record<string, (d: ListingDraft) => DraftField<string | number>> = {
  ps_category: (d) => d.categoryId,
  ps_product_name: (d) => d.name,
  ps_product_description: (d) => d.description,
  ps_sku_parent_short: (d) => d.parentSku,
  ps_price: (d) => d.priceSgd,
  ps_stock: (d) => d.stock,
  ps_weight: (d) => d.weightKg,
  ps_length: (d) => d.lengthCm,
  ps_width: (d) => d.widthCm,
  ps_height: (d) => d.heightCm,
  ps_item_cover_image: (d) => d.coverImage,
  ...Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [
      `ps_item_image_${i + 1}`,
      (d: ListingDraft): DraftField<string> => ({ value: d.images.value?.[i] ?? null, source: d.images.source, check: i === 0 ? d.images.check : null }),
    ])
  ),
};
/** Keys NEXUS needs to find in row 1, or the file is not the basic template. */
export const REQUIRED_KEYS = ["ps_product_name", "ps_product_description", "ps_price", "ps_weight", "ps_category"];
/** Channel switches ("channel_id.<n>"): set by the Owner for the channels he enabled in his shop. */
const CHANNEL_CHECK = "Set On for the delivery channel you enabled in Shop Settings.";

export interface TemplateColumn {
  letter: string;
  key: string;
  label: string;
  requirement: string;
}
export interface ParsedTemplate {
  entries: ZipEntry[];
  sheetPath: string;
  sheetXml: string;
  columns: TemplateColumn[];
  firstDataRow: number;
  categories: Array<{ id: string; name: string }>;
}

export class TemplateError extends Error {
  statusCode = 400;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
const escapeXml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // XML 1.0 forbids most control characters.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ");

export function colToIndex(letter: string): number {
  return letter.split("").reduce((n, c) => n * 26 + (c.charCodeAt(0) - 64), 0);
}
export function indexToCol(n: number): string {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sheetPathFor(entries: ZipEntry[], sheetName: string): string | null {
  const wb = entries.find((e) => e.name === "xl/workbook.xml")?.data.toString("utf8") || "";
  const rels = entries.find((e) => e.name === "xl/_rels/workbook.xml.rels")?.data.toString("utf8") || "";
  const sheet = [...wb.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((tag) => decode((tag.match(/name="([^"]*)"/) || [])[1] || "") === sheetName);
  const rid = sheet && (sheet.match(/r:id="([^"]+)"/) || [])[1];
  if (!rid) return null;
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((tag) => tag.includes(`Id="${rid}"`));
  const target = rel && (rel.match(/Target="([^"]+)"/) || [])[1];
  if (!target) return null;
  return target.startsWith("/") ? target.slice(1) : `xl/${target}`;
}

function sharedStrings(entries: ZipEntry[]): string[] {
  const xml = entries.find((e) => e.name === "xl/sharedStrings.xml")?.data.toString("utf8") || "";
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
}

/** Every row of a sheet in one pass: row number to (column letter to text). */
function allRows(sheetXml: string, ss: string[]): Map<number, Map<string, string>> {
  const rows = new Map<number, Map<string, string>>();
  for (const [, r, body] of sheetXml.matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) rows.set(Number(r), cellsOf(body, ss));
  return rows;
}
function rowCells(sheetXml: string, rowNum: number, ss: string[]): Map<string, string> {
  const row = sheetXml.match(new RegExp(`<row [^>]*r="${rowNum}"[^>]*>([\\s\\S]*?)</row>`));
  return row ? cellsOf(row[1], ss) : new Map();
}
function cellsOf(body: string, ss: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, col, attrs, inner] of body.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    if (!inner) continue;
    const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    const inline = (inner.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1];
    const text = /t="s"/.test(attrs) ? ss[Number(v)] : inline !== undefined ? decode(inline) : v !== undefined ? decode(v) : undefined;
    if (text !== undefined) out.set(col, text);
  }
  return out;
}

/** Reads the Owner's template. Throws with a plain message when it is not Shopee's basic template. */
export function parseTemplate(buf: Buffer): ParsedTemplate {
  const entries = readZip(buf);
  const sheetPath = sheetPathFor(entries, TEMPLATE_SHEET);
  const sheet = sheetPath && entries.find((e) => e.name === sheetPath);
  if (!sheetPath || !sheet) throw new TemplateError(`This file has no "${TEMPLATE_SHEET}" sheet. Download the Basic Template again from Seller Centre > My Products > Mass Upload.`);
  const sheetXml = sheet.data.toString("utf8");
  const ss = sharedStrings(entries);
  const keys = rowCells(sheetXml, 1, ss);
  const labels = rowCells(sheetXml, 3, ss);
  const reqs = rowCells(sheetXml, 4, ss);
  const columns: TemplateColumn[] = [...keys.entries()]
    .map(([letter, raw]) => ({ letter, key: raw.split("|")[0].trim(), label: labels.get(letter) || raw, requirement: reqs.get(letter) || "Optional" }))
    .sort((a, b) => colToIndex(a.letter) - colToIndex(b.letter));
  const have = new Set(columns.map((c) => c.key));
  const missing = REQUIRED_KEYS.filter((k) => !have.has(k));
  if (missing.length) throw new TemplateError(`This does not look like Shopee's basic Mass Upload template (missing: ${missing.join(", ")}). Download it again from Seller Centre.`);
  const rowNums = [...sheetXml.matchAll(/<row [^>]*r="(\d+)"/g)].map((m) => Number(m[1]));
  const firstDataRow = Math.max(7, ...rowNums.map((n) => n + 1));
  const catPath = sheetPathFor(entries, CATEGORY_SHEET);
  const catXml = catPath ? entries.find((e) => e.name === catPath)?.data.toString("utf8") || "" : "";
  const categories: Array<{ id: string; name: string }> = [];
  if (catXml) {
    for (const [n, cells] of allRows(catXml, ss)) {
      if (n < 4) continue;
      const id = cells.get("B");
      const name = cells.get("A");
      if (id && /^\d{4,9}$/.test(id) && name) categories.push({ id, name: name.replace(/^\d+-/, "") });
    }
  }
  return { entries, sheetPath, sheetXml, columns, firstDataRow, categories };
}

const STOP = new Set(["and", "the", "for", "with", "others", "accessories", "led", "portable", "mini", "new", "gadget", "gift", "device"]);
/** Words that appear in many unrelated categories: a match on them alone is not enough. */
const WEAK = new Set(["light", "set", "kit", "care", "home", "living", "personal", "beauty", "health", "night", "foldable", "device", "tool", "wellnes", "panel", "part", "red"]);
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, "")));

/** Up to 3 category suggestions from the template's own category list, by shared words. Suggestions only. */
export function suggestCategories(text: string, categories: Array<{ id: string; name: string }>, max = 3): Array<{ id: string; name: string }> {
  const want = words(text);
  return categories
    .map((c) => {
      const leaf = c.name.split("/").pop() || c.name;
      const lw = words(leaf);
      const all = words(c.name);
      let score = 0;
      for (const w of want) {
        if (lw.has(w)) score += WEAK.has(w) ? 1 : 3;
        else if (all.has(w)) score += 1;
      }
      return { c, score };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name))
    .slice(0, max)
    .map((x) => x.c);
}

/** Adds a yellow fill and a cell style that uses it. Returns the new style index, or null if the styles file is unusual. */
function addHighlightStyle(stylesXml: string): { xml: string; index: number } | null {
  const fills = stylesXml.match(/<fills count="(\d+)">([\s\S]*?)<\/fills>/);
  const xfs = stylesXml.match(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/);
  if (!fills || !xfs) return null;
  const fillId = Number(fills[1]);
  const xfIndex = Number(xfs[1]);
  const fill = '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill>';
  const xf = `<xf numFmtId="49" fontId="0" fillId="${fillId}" borderId="0" applyFill="1" applyNumberFormat="1"/>`;
  let xml = stylesXml.replace(fills[0], `<fills count="${fillId + 1}">${fills[2]}${fill}</fills>`);
  xml = xml.replace(/<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/, `<cellXfs count="${xfIndex + 1}">${xfs[2]}${xf}</cellXfs>`);
  return { xml, index: xfIndex };
}

function colStyles(sheetXml: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const [, attrs] of sheetXml.matchAll(/<col\b([^>]*)\/?>(?:<\/col>)?/g)) {
    const min = Number((attrs.match(/min="(\d+)"/) || [])[1]);
    const max = Number((attrs.match(/max="(\d+)"/) || [])[1]);
    const style = (attrs.match(/style="(\d+)"/) || [])[1];
    if (style && min && max) for (let i = min; i <= max; i++) out.set(i, style);
  }
  return out;
}

export interface CellPlan {
  column: TemplateColumn;
  value: string | number | null;
  source: string;
  check: string | null;
}
export interface RowPlan {
  draft: ListingDraft;
  row: number;
  cells: CellPlan[];
  categorySuggestions: Array<{ id: string; name: string }>;
}

export function planRows(t: ParsedTemplate, drafts: ListingDraft[]): RowPlan[] {
  return drafts.map((d, i) => {
    const cells = t.columns.map((column): CellPlan => {
      const fn = COLUMN_MAP[column.key];
      if (fn) {
        const f = fn(d);
        return { column, value: f.value, source: f.source, check: f.check };
      }
      if (column.key.startsWith("channel_id")) return { column, value: null, source: "Your shop setting", check: CHANNEL_CHECK };
      // Variations, size charts, GTIN, pre-order and Shopee's own Fail Reason column: left for the Owner or Shopee.
      return { column, value: null, source: "Left blank", check: null };
    });
    return { draft: d, row: t.firstDataRow + i, cells, categorySuggestions: suggestCategories(d.keywords, t.categories) };
  });
}

function cellXml(ref: string, value: string | number | null, style: string | null): string {
  const s = style ? ` s="${style}"` : "";
  if (value === null || value === "") return `<c r="${ref}"${s}/>`;
  if (typeof value === "number") return `<c r="${ref}"${s}><v>${value}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/** A filled copy of the template. The original bytes are never changed. */
export function buildWorkbook(t: ParsedTemplate, plans: RowPlan[]): Buffer {
  const styles = t.entries.find((e) => e.name === "xl/styles.xml");
  const hl = styles ? addHighlightStyle(styles.data.toString("utf8")) : null;
  const colStyle = colStyles(t.sheetXml);
  const rowsXml = plans
    .map((p) => {
      const cells = p.cells
        .filter((c) => c.value !== null || c.check)
        .map((c) => {
          const idx = colToIndex(c.column.letter);
          const style = c.check && hl ? String(hl.index) : colStyle.get(idx) || null;
          return cellXml(`${c.column.letter}${p.row}`, c.value, style);
        })
        .join("");
      return `<row r="${p.row}">${cells}</row>`;
    })
    .join("");
  let xml = t.sheetXml;
  if (/<sheetData\/>/.test(xml)) xml = xml.replace("<sheetData/>", `<sheetData>${rowsXml}</sheetData>`);
  else xml = xml.replace("</sheetData>", `${rowsXml}</sheetData>`);
  const lastCol = t.columns.length ? t.columns[t.columns.length - 1].letter : "A";
  const lastRow = plans.length ? plans[plans.length - 1].row : t.firstDataRow - 1;
  xml = xml.replace(/<dimension ref="[^"]*"\s*(?:\/>|><\/dimension>)/, `<dimension ref="A1:${lastCol}${lastRow}"/>`);
  const entries = t.entries.map((e) => {
    if (e.name === t.sheetPath) return { name: e.name, data: Buffer.from(xml, "utf8") };
    if (hl && e.name === "xl/styles.xml") return { name: e.name, data: Buffer.from(hl.xml, "utf8") };
    return e;
  });
  return writeZip(entries);
}

const show = (v: string | number | null) => (v === null || v === "" ? "(blank)" : typeof v === "number" ? String(v) : v.length > 90 ? `${v.slice(0, 90)}...` : v);

/** The check list that goes beside the file: every filled value with its source, every blank to fill. */
export function checkList(plans: RowPlan[], fileName: string, today: string): string {
  const out: string[] = [
    `# Check before you upload: ${fileName}`,
    "",
    `Made by NEXUS Product Finder on ${today}. NEXUS has NOT uploaded anything.`,
    "",
    "How to upload (you do this yourself):",
    "1. Fill the yellow cells in the Template sheet (or fix them later on Shopee's edit page).",
    "2. In Seller Centre go to My Products > Mass Function > Mass Upload, and upload this file.",
    "3. Shopee saves the products as unpublished. Publish each one only after you have checked a sample.",
    "",
  ];
  for (const p of plans) {
    out.push(`## Row ${p.row}: ${p.draft.name.value || "(no name)"}`, "");
    const mustFill = p.cells.filter((c) => c.value === null && /mandatory/i.test(c.column.requirement) && !/^Conditional/i.test(c.column.requirement));
    if (mustFill.length) out.push(`Shopee needs these before upload: ${mustFill.map((c) => c.column.label).join(", ")}.`, "");
    out.push("| Column | Value | Where it came from | Check |", "|---|---|---|---|");
    for (const c of p.cells.filter((x) => x.value !== null || x.check)) {
      out.push(`| ${c.column.label} | ${show(c.value).replace(/\|/g, "/").replace(/\n/g, " ")} | ${c.source} | ${c.check || ""} |`);
    }
    out.push("");
    if (p.categorySuggestions.length) {
      out.push("Category ideas from your template's own category list (pick one in Seller Centre, or leave blank for Shopee to suggest):");
      out.push(...p.categorySuggestions.map((c) => `- ${c.id}: ${c.name}`), "");
    } else {
      out.push("No category match found in the template's list. Pick one in Seller Centre's category tree, or leave blank for Shopee to suggest.", "");
    }
    if (p.draft.rules.length) out.push("Rules:", ...p.draft.rules.map((r) => `- ${r}`), "");
  }
  return out.join("\n");
}
