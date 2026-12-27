import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import { EMPTY_DATA, type ProductData } from "../product-finder/rules";
import { FinderError, requireFinder, type FinderUser } from "../product-finder/service";
import { listingDraftFor } from "./listing";
import type { ShopAdapter } from "./adapters";
import { MAX_PRODUCTS_PER_FILE, buildWorkbook, checkList, parseTemplate, planRows } from "./shopee-mass-upload";

/**
 * "Export for Shopee": a filled copy of the Owner's Mass Upload template for any products he picks.
 * Files are written to a new export folder; the downloaded template itself is never changed.
 * Nothing is uploaded: the Owner uploads the file in Seller Centre himself.
 */

const SHOP_ROOT = () => path.join(os.homedir(), "Projects", "shiok-gadgets");
export function templateDir(): string {
  return process.env.NEXUS_SHOPEE_TEMPLATE_DIR || path.join(SHOP_ROOT(), "shopee-templates");
}
export function exportDir(): string {
  return process.env.NEXUS_SHOP_EXPORT_DIR || path.join(SHOP_ROOT(), "shopee-exports");
}

/** The newest .xlsx in the template folder (the Owner's latest download from Seller Centre). */
export async function findTemplate(dir = templateDir()): Promise<string> {
  let names: string[] = [];
  try {
    names = (await fs.readdir(dir)).filter((n) => n.toLowerCase().endsWith(".xlsx") && !n.startsWith("~$"));
  } catch {
    names = [];
  }
  if (names.length === 0) {
    throw new FinderError(`No Shopee template found. Download the Basic Template from Seller Centre > My Products > Mass Function > Mass Upload, and save it in ${dir}.`, 409);
  }
  const stats = await Promise.all(names.map(async (n) => ({ n, t: (await fs.stat(path.join(dir, n))).mtimeMs })));
  stats.sort((a, b) => b.t - a.t);
  return path.join(dir, stats[0].n);
}

export interface ExportDeps {
  templateDir: string;
  outDir: string;
  now?: Date;
}
export function defaultExportDeps(): ExportDeps {
  return { templateDir: templateDir(), outDir: exportDir() };
}

export interface ExportResult {
  file: string;
  checkFile: string;
  products: number;
  template: string;
}

function stamp(now: Date): string {
  const sg = new Date(now.getTime() + 8 * 3600 * 1000);
  return `${sgToday(now)}-${String(sg.getUTCHours()).padStart(2, "0")}${String(sg.getUTCMinutes()).padStart(2, "0")}${String(sg.getUTCSeconds()).padStart(2, "0")}`;
}

/** Writes the filled template and its check list for the given products (researched ones only). */
export async function exportForShopee(user: FinderUser, workspaceId: string, productIds: string[], deps: ExportDeps = defaultExportDeps()): Promise<ExportResult> {
  await requireFinder(user, workspaceId);
  const ids = [...new Set(productIds)].slice(0, MAX_PRODUCTS_PER_FILE);
  if (ids.length === 0) throw new FinderError("Pick at least one product to export.");
  const rows = await prisma.finderProduct.findMany({ where: { workspaceId, id: { in: ids }, status: "READY" } });
  if (rows.length === 0) throw new FinderError("None of these products has research yet. Nothing to export.", 409);
  const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is (typeof rows)[number] => Boolean(r));
  const drafts = ordered.map((r) => {
    let data: ProductData = EMPTY_DATA;
    try {
      data = { ...EMPTY_DATA, ...JSON.parse(r.dataJson) };
    } catch {
      data = EMPTY_DATA;
    }
    return listingDraftFor({ id: r.id, slug: r.slug, name: r.name, niche: r.niche, data });
  });

  const template = await findTemplate(deps.templateDir);
  const parsed = parseTemplate(await fs.readFile(template));
  const plans = planRows(parsed, drafts);
  const book = buildWorkbook(parsed, plans);

  const outDir = path.resolve(deps.outDir);
  if (outDir === path.resolve(path.dirname(template))) throw new FinderError("The export folder must be different from the template folder, so your template is never changed.");
  await fs.mkdir(outDir, { recursive: true });
  const now = deps.now || new Date();
  const base = `Shopee-mass-upload-${stamp(now)}-${plans.length}-product${plans.length === 1 ? "" : "s"}`;
  const file = path.join(outDir, `${base}.xlsx`);
  const checkFile = path.join(outDir, `${base}-CHECK-BEFORE-UPLOAD.md`);
  // "wx": never overwrite an earlier export.
  await fs.writeFile(file, book, { flag: "wx" });
  await fs.writeFile(checkFile, checkList(plans, path.basename(file), sgToday(now)).replace(/\r?\n/g, "\r\n"), { flag: "wx", encoding: "utf8" });
  return { file, checkFile, products: plans.length, template };
}

/** The Mass Upload adapter in the shop layer: hidden drafts by file, uploaded by the Owner. */
export function shopeeMassUploadAdapter(write: (ids: string[]) => Promise<ExportResult>): ShopAdapter {
  return {
    key: "shopee_mass_upload",
    name: "Shopee Mass Upload file",
    kind: "file",
    availability: () => ({ available: true, reason: "Works now. You upload the file yourself in Seller Centre." }),
    createDraftListings: async (drafts) => {
      const res = await write(drafts.map((d) => d.productId));
      return {
        nextStep: "Open Seller Centre > My Products > Mass Function > Mass Upload and upload the file. Shopee keeps them unpublished until you publish.",
        files: [res.file, res.checkFile],
      };
    },
  };
}
