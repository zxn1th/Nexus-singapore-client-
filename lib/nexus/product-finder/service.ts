import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "../../prisma";
import { requireWorkspaceAccess } from "../../workspaces/authorization";
import { sgToday } from "../invoices/invoices";
import type { ConnectorToolResult } from "../connectors/core/types";
import {
  DASHBOARD_SIZE,
  DEFAULT_FINDER_MODE,
  EMPTY_DATA,
  EXAMPLES,
  FINDER_MODES,
  FINDER_SWITCH_KEY,
  Filters,
  SupplierSend,
  VERDICT_LABEL,
  applyFilters,
  finderAllowed,
  handoffsFor,
  isNexusOwner,
  ownerIdsFrom,
  parseSeed,
  pendingDraft,
  rankProducts,
  reelBrief,
  slugify,
  supplierMessage,
  type FiltersValue,
  type FinderMode,
  type HandoffItem,
  type ProductData,
  type ProductDraft,
  type Verdict,
} from "./rules";

/**
 * Winning Product Finder (owner-only test feature). Everything is stored in this workspace on this PC.
 * The AI part (Find products) lives in research.ts. Sending is never done here: a supplier email is
 * queued as a Gmail action that waits in Approvals until the Owner presses Approve.
 */

export class FinderError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
    this.name = "FinderError";
  }
}
export const NOT_AVAILABLE = "Product Finder is not available on this NEXUS.";
export const SWITCHED_OFF = "Product Finder is switched off.";

export interface FinderUser {
  id: string;
  isAdmin?: boolean | null;
  email?: string | null;
  username?: string | null;
}

// ---------------------------------------------------------------- access

export async function finderMode(): Promise<FinderMode> {
  const row = await prisma.featureSwitch.findUnique({ where: { key: FINDER_SWITCH_KEY } });
  return (FINDER_MODES as readonly string[]).includes(row?.mode || "") ? (row!.mode as FinderMode) : DEFAULT_FINDER_MODE;
}

export function userIsOwner(user: FinderUser): boolean {
  return isNexusOwner(user, ownerIdsFrom(process.env.NEXUS_OWNER_IDS));
}

export interface FinderAccess {
  allowed: boolean;
  mode: FinderMode;
  /** Only the Owner sees the switch. */
  canSwitch: boolean;
}
export async function finderAccess(user: FinderUser): Promise<FinderAccess> {
  const owner = userIsOwner(user);
  const mode = await finderMode();
  return { allowed: finderAllowed(mode, owner), mode, canSwitch: owner };
}

/** Owner only. Other users never learn the switch exists: they get "not available". */
export async function setFinderMode(user: FinderUser, mode: FinderMode): Promise<FinderAccess> {
  if (!userIsOwner(user)) throw new FinderError(NOT_AVAILABLE, 404);
  if (!(FINDER_MODES as readonly string[]).includes(mode)) throw new FinderError("Unknown switch setting.");
  await prisma.featureSwitch.upsert({ where: { key: FINDER_SWITCH_KEY }, create: { key: FINDER_SWITCH_KEY, mode, updatedBy: user.id }, update: { mode, updatedBy: user.id } });
  return finderAccess(user);
}

/** Every Product Finder call starts here: the Owner, the switch on, and a member of this workspace. */
export async function requireFinder(user: FinderUser, workspaceId: string) {
  const access = await finderAccess(user);
  if (!access.canSwitch) throw new FinderError(NOT_AVAILABLE, 404);
  if (!access.allowed) throw new FinderError(SWITCHED_OFF, 403);
  return requireWorkspaceAccess(user.id, workspaceId);
}

// ---------------------------------------------------------------- the researcher's seed file

export function defaultSeedPath(): string {
  return process.env.NEXUS_PRODUCT_FINDER_SEED || path.join(os.homedir(), "Projects", "saik-jarvis", "research", "nexus-next", "product-finder-seed.json");
}
export interface SeedDeps {
  readSeed: () => Promise<unknown | null>;
}
export function defaultSeedDeps(): SeedDeps {
  return {
    readSeed: async () => {
      try {
        return JSON.parse(await fs.readFile(defaultSeedPath(), "utf8"));
      } catch {
        return null;
      }
    },
  };
}

function draftRow(d: ProductDraft) {
  return {
    name: d.name,
    niche: d.niche,
    status: d.status,
    score: d.score,
    verdict: d.verdict,
    saturation: d.saturation,
    priceLow: d.priceLow,
    priceHigh: d.priceHigh,
    dataJson: JSON.stringify(d.data),
    checkedAt: d.checkedAt,
  };
}

/**
 * Loads the 3 researched examples. A readable seed replaces each example with its real research.
 * No seed (or a broken one): an example nobody has loaded yet shows as "research pending", and one
 * loaded before keeps its last real research. Returns the seed's problems for the page.
 */
export async function loadSeed(workspaceId: string, deps: SeedDeps = defaultSeedDeps()): Promise<{ loaded: number; problems: string[]; seedFound: boolean }> {
  const raw = await deps.readSeed();
  const { drafts, problems } = raw === null ? { drafts: [], problems: [] } : parseSeed(raw);
  for (const d of drafts) {
    await prisma.finderProduct.upsert({
      where: { workspaceId_slug: { workspaceId, slug: d.slug } },
      create: { workspaceId, slug: d.slug, origin: "SEED", ...draftRow(d) },
      update: { origin: "SEED", ...draftRow(d) },
    });
  }
  const have = new Set(drafts.map((d) => d.slug));
  for (const ex of EXAMPLES) {
    if (have.has(ex.slug)) continue;
    const existing = await prisma.finderProduct.findUnique({ where: { workspaceId_slug: { workspaceId, slug: ex.slug } }, select: { id: true } });
    if (!existing) await prisma.finderProduct.create({ data: { workspaceId, slug: ex.slug, origin: "SEED", ...draftRow(pendingDraft(ex)) } });
  }
  return { loaded: drafts.length, problems, seedFound: raw !== null };
}

// ---------------------------------------------------------------- views

const parseData = (text: string): ProductData => {
  try {
    return { ...EMPTY_DATA, ...(JSON.parse(text) as Partial<ProductData>) };
  } catch {
    return { ...EMPTY_DATA };
  }
};

export interface ProductCardView {
  id: string;
  slug: string;
  name: string;
  niche: string;
  status: "READY" | "PENDING";
  origin: string;
  score: number | null;
  verdict: Verdict | null;
  verdictLabel: string | null;
  verdictSummary: string | null;
  saturation: string | null;
  priceLow: number | null;
  priceHigh: number | null;
  priceBasis: string | null;
  marginPct: number | null;
  marginBasis: string | null;
  topAngle: string | null;
  checkedOn: string | null;
  saved: boolean;
}

type ProductRow = Awaited<ReturnType<typeof prisma.finderProduct.findMany>>[number];

function cardView(row: ProductRow, saved: Set<string>): ProductCardView {
  const d = parseData(row.dataJson);
  const verdict = (row.verdict as Verdict | null) || null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    niche: row.niche,
    status: row.status === "READY" ? "READY" : "PENDING",
    origin: row.origin,
    score: row.score,
    verdict,
    verdictLabel: verdict ? VERDICT_LABEL[verdict] : null,
    verdictSummary: d.verdictText?.summary || null,
    saturation: row.saturation,
    priceLow: row.priceLow,
    priceHigh: row.priceHigh,
    priceBasis: d.priceBand?.basis || null,
    marginPct: d.margin?.marginPct.value ?? null,
    marginBasis: d.margin?.marginPct.basis || null,
    topAngle: d.angles[0] || null,
    checkedOn: d.checkedOn,
    saved: saved.has(row.id),
  };
}

async function savedIds(workspaceId: string, userId: string): Promise<Set<string>> {
  const rows = await prisma.finderSaved.findMany({ where: { workspaceId, userId }, select: { productId: true } });
  return new Set(rows.map((r) => r.productId));
}

export interface FinderListView {
  items: ProductCardView[];
  total: number;
  hiddenNoPrice: number;
  hiddenPending: number;
  niches: string[];
  seed: { found: boolean; problems: string[] };
  lastSearch: { at: string; outcome: string; found: number } | null;
}

const MAX_ROWS = 500;

/** The dashboard (no filters: the top 10) or a search (filters: every match, best first). */
export async function listProducts(user: FinderUser, workspaceId: string, rawFilters: unknown = {}, deps: SeedDeps = defaultSeedDeps()): Promise<FinderListView> {
  await requireFinder(user, workspaceId);
  const filters: FiltersValue = Filters.parse(rawFilters ?? {});
  const seed = await loadSeed(workspaceId, deps);
  const [rows, saved, last] = await Promise.all([
    prisma.finderProduct.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" }, take: MAX_ROWS }),
    savedIds(workspaceId, user.id),
    prisma.finderSearch.findFirst({ where: { workspaceId }, orderBy: { createdAt: "desc" } }),
  ]);
  const searching = Object.keys(filters).length > 0;
  const result = searching ? applyFilters(rows, filters) : { items: rankProducts(rows).slice(0, DASHBOARD_SIZE), hiddenNoPrice: 0, hiddenPending: 0 };
  return {
    items: result.items.map((r) => cardView(r, saved)),
    total: rows.length,
    hiddenNoPrice: result.hiddenNoPrice,
    hiddenPending: result.hiddenPending,
    niches: [...new Set(rows.map((r) => r.niche))].sort(),
    seed: { found: seed.seedFound, problems: seed.problems },
    lastSearch: last ? { at: last.createdAt.toISOString(), outcome: last.outcome, found: last.found } : null,
  };
}

export async function listSaved(user: FinderUser, workspaceId: string): Promise<ProductCardView[]> {
  await requireFinder(user, workspaceId);
  const rows = await prisma.finderSaved.findMany({ where: { workspaceId, userId: user.id }, include: { product: true }, orderBy: { createdAt: "desc" } });
  const ids = new Set(rows.map((r) => r.productId));
  return rankProducts(rows.map((r) => r.product)).map((p) => cardView(p, ids));
}

async function requireProduct(workspaceId: string, productId: string) {
  const row = await prisma.finderProduct.findFirst({ where: { id: productId, workspaceId } });
  if (!row) throw new FinderError("That product is not in this workspace.", 404);
  return row;
}

export interface ProductDetailView extends ProductCardView {
  data: ProductData;
  workspaceType: string;
  sentTo: Array<{ systemKey: string; at: string }>;
  supplierMessages: Array<{ id: string; toEmail: string | null; subject: string; body: string; status: string; pendingActionId: string | null; at: string }>;
  gmailConnected: boolean;
  briefPath: string | null;
}

async function gmailConnection(workspaceId: string) {
  return prisma.connectorConnection.findFirst({
    where: { workspaceId, status: "CONNECTED", connectorDefinition: { key: "google_gmail" } },
    orderBy: { connectedAt: "desc" },
    select: { id: true },
  });
}

export function briefsDir(): string {
  return process.env.NEXUS_PRODUCT_BRIEFS_DIR || path.join(os.homedir(), "Projects", "nexus-reels", "PRODUCT-BRIEFS");
}
export function briefPathFor(slug: string, dir = briefsDir()): string {
  const safe = slugify(slug);
  return path.join(dir, safe, "brief.md");
}

export async function getProduct(user: FinderUser, workspaceId: string, productId: string): Promise<ProductDetailView> {
  await requireFinder(user, workspaceId);
  const row = await requireProduct(workspaceId, productId);
  const [saved, handoffs, messages, gmail, ws] = await Promise.all([
    savedIds(workspaceId, user.id),
    prisma.finderHandoff.findMany({ where: { productId: row.id }, select: { systemKey: true, updatedAt: true } }),
    prisma.finderSupplierMessage.findMany({ where: { productId: row.id }, orderBy: { createdAt: "desc" }, take: 5 }),
    gmailConnection(workspaceId),
    prisma.workspace.findUnique({ where: { id: workspaceId }, select: { type: true } }),
  ]);
  const brief = briefPathFor(row.slug);
  const briefExists = await fs
    .access(brief)
    .then(() => true)
    .catch(() => false);
  return {
    ...cardView(row, saved),
    data: parseData(row.dataJson),
    workspaceType: ws?.type || "BUSINESS",
    sentTo: handoffs.map((h) => ({ systemKey: h.systemKey, at: h.updatedAt.toISOString() })),
    supplierMessages: messages.map((m) => ({ id: m.id, toEmail: m.toEmail, subject: m.subject, body: m.body, status: m.status, pendingActionId: m.pendingActionId, at: m.createdAt.toISOString() })),
    gmailConnected: Boolean(gmail),
    briefPath: briefExists ? brief : null,
  };
}

// ---------------------------------------------------------------- saved

export async function setSaved(user: FinderUser, workspaceId: string, productId: string, saved: boolean): Promise<{ saved: boolean }> {
  await requireFinder(user, workspaceId);
  await requireProduct(workspaceId, productId);
  if (saved) {
    await prisma.finderSaved.upsert({ where: { productId_userId: { productId, userId: user.id } }, create: { workspaceId, productId, userId: user.id }, update: {} });
  } else {
    await prisma.finderSaved.deleteMany({ where: { productId, userId: user.id } });
  }
  return { saved };
}

// ---------------------------------------------------------------- supplier message (approval-gated)

/** "Draft supplier message": NEXUS writes it; nothing is sent. */
export async function draftSupplierMessage(user: FinderUser, workspaceId: string, productId: string) {
  await requireFinder(user, workspaceId);
  const row = await requireProduct(workspaceId, productId);
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, type: true } });
  const draft = supplierMessage(row.name, { businessName: ws?.type === "BUSINESS" ? ws.name : null });
  const saved = await prisma.finderSupplierMessage.create({ data: { workspaceId, productId, subject: draft.subject, body: draft.body, status: "DRAFT", createdBy: user.id } });
  return { id: saved.id, subject: saved.subject, body: saved.body, status: saved.status };
}

export interface SupplierToolCall {
  workspaceId: string;
  userId: string;
  connectionId: string;
  toolKey: "gmail.send_message";
  input: { to: string; subject: string; bodyText: string };
}
export interface SupplierDeps {
  /** connectorService.executeTool. With no approved action id it can only queue the send for Approve. */
  executeTool: (call: SupplierToolCall) => Promise<ConnectorToolResult>;
}

/**
 * "Send for approval": the email goes to NEXUS > Approvals as a Gmail send. It is sent from the
 * connected Gmail only when the Owner presses Approve there. Nothing is sent from here.
 */
export async function queueSupplierEmail(user: FinderUser, workspaceId: string, productId: string, raw: unknown, deps: SupplierDeps) {
  await requireFinder(user, workspaceId);
  const row = await requireProduct(workspaceId, productId);
  const msg = SupplierSend.parse(raw);
  const gmail = await gmailConnection(workspaceId);
  if (!gmail) throw new FinderError("Connect Gmail in Integrations first. Then press Send for approval again.", 409);
  const result = await deps.executeTool({
    workspaceId,
    userId: user.id,
    connectionId: gmail.id,
    toolKey: "gmail.send_message",
    input: { to: msg.to, subject: msg.subject, bodyText: msg.body },
  });
  const pendingActionId = result.status === "APPROVAL_REQUIRED" ? (result.data as { pendingActionId?: string } | undefined)?.pendingActionId : undefined;
  if (!pendingActionId) {
    throw new FinderError(result.error?.message || "NEXUS could not put this email in Approvals. Nothing was sent.", 502);
  }
  const saved = await prisma.finderSupplierMessage.create({
    data: { workspaceId, productId: row.id, toEmail: msg.to, subject: msg.subject, body: msg.body, status: "WAITING_APPROVAL", pendingActionId, createdBy: user.id },
  });
  return { id: saved.id, status: saved.status, pendingActionId };
}

// ---------------------------------------------------------------- Business Systems

/** "Send to Business Systems": angles and hooks to Marketing, suppliers to Operations, price and margin to Finance. */
export async function sendToSystems(user: FinderUser, workspaceId: string, productId: string) {
  await requireFinder(user, workspaceId);
  const row = await requireProduct(workspaceId, productId);
  if (row.status !== "READY") throw new FinderError("This product's research is still pending. There is nothing to send yet.", 409);
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { type: true } });
  if (ws?.type === "PERSONAL") throw new FinderError("Business Systems is for business workspaces. Open one of your business workspaces to use it.", 409);
  const handoffs = handoffsFor(row.name, parseData(row.dataJson));
  for (const h of handoffs) {
    await prisma.finderHandoff.upsert({
      where: { productId_systemKey: { productId: row.id, systemKey: h.systemKey } },
      create: { workspaceId, productId: row.id, systemKey: h.systemKey, title: h.title, itemsJson: JSON.stringify(h.items), createdBy: user.id },
      update: { title: h.title, itemsJson: JSON.stringify(h.items), createdBy: user.id },
    });
  }
  return { sent: handoffs.map((h) => ({ systemKey: h.systemKey, items: h.items.length })) };
}

export interface FinderHandoffView {
  productId: string;
  title: string;
  items: HandoffItem[];
  at: string;
}
/** What Product Finder sent to each part, for the Business Systems page. Empty when nothing was sent. */
export async function handoffsBySystem(workspaceId: string): Promise<Record<string, FinderHandoffView[]>> {
  const rows = await prisma.finderHandoff.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" }, take: 60 });
  const out: Record<string, FinderHandoffView[]> = {};
  for (const r of rows) {
    let items: HandoffItem[] = [];
    try {
      items = JSON.parse(r.itemsJson);
    } catch {
      items = [];
    }
    (out[r.systemKey] ||= []).push({ productId: r.productId, title: r.title, items, at: r.updatedAt.toISOString() });
  }
  return out;
}

// ---------------------------------------------------------------- reel brief for Ravi

export interface BriefDeps {
  dir: string;
  now?: Date;
}
/** "Make videos": writes the brief for Ravi's reel workflow. It does not make a video. */
export async function writeReelBrief(user: FinderUser, workspaceId: string, productId: string, deps: BriefDeps = { dir: briefsDir() }): Promise<{ path: string }> {
  await requireFinder(user, workspaceId);
  const row = await requireProduct(workspaceId, productId);
  if (row.status !== "READY") throw new FinderError("This product's research is still pending. Make videos after it is researched.", 409);
  const file = briefPathFor(row.slug, deps.dir);
  const root = path.resolve(deps.dir);
  if (!path.resolve(file).startsWith(root + path.sep)) throw new FinderError("NEXUS could not make a safe file name for this product.");
  const text = reelBrief({ slug: row.slug, name: row.name, score: row.score, verdict: row.verdict as Verdict | null, data: parseData(row.dataJson) }, sgToday(deps.now || new Date()));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text.replace(/\r?\n/g, "\r\n"), "utf8");
  return { path: file };
}
