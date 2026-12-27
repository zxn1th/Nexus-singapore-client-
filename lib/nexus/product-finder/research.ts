import { connectionService } from "../../ai/connection.service";
import { DATA_BLOCK_RULE, wrapExtract } from "../../ai/prompt-safety";
import { prisma } from "../../prisma";
import { sgToday } from "../invoices/invoices";
import { defaultFetchText, liveCheck, type FetchedText } from "./live-check";
import { DASHBOARD_SIZE, FACTORS, Filters, aiProductToDraft, checkAiProducts, parseAiJson, type FiltersValue } from "./rules";
import { FinderError, requireFinder, type FinderUser } from "./service";

/**
 * "Find products": the user's own connected AI suggests up to 10 products and scores the 11 factors
 * (judgement, labelled estimate). It is told not to give prices, links or sales numbers, and any line
 * that has one is dropped. Prices and supplier costs come only from the live check (public pages,
 * robots.txt obeyed). No AI connected: nothing is made up; the page asks the user to connect one.
 */

export interface FinderRuntime {
  providerType: unknown;
  adapter: { generate: (messages: Array<{ role: string; content: string }>, options: Record<string, unknown>, config: unknown) => Promise<{ text?: string }> };
  config: unknown;
}
export interface FindDeps {
  resolveProvider: (workspaceId: string, userId: string) => Promise<FinderRuntime>;
  fetchText: (url: string) => Promise<FetchedText | null>;
  now?: Date;
}
export function defaultFindDeps(): FindDeps {
  return {
    resolveProvider: (workspaceId, userId) => connectionService.resolveActiveProvider(workspaceId, { userId }) as Promise<FinderRuntime>,
    fetchText: defaultFetchText,
  };
}

export type FindOutcome = "FOUND" | "NO_AI" | "AI_FAILED";
export interface FindResult {
  outcome: FindOutcome;
  found: number;
  dropped: number;
  productIds: string[];
}

const SYSTEM_PROMPT = `You help a new online seller in Singapore pick ONE product to build a small brand around (Shopee, Lazada, TikTok Shop).
Suggest up to ${DASHBOARD_SIZE} different early-stage products that fit the request. For each, score these 11 factors from 0 to 10 with a one-line reason:
${FACTORS.map((f) => `- ${f.key} (${f.label})`).join("\n")}
For competition and saturation, a HIGHER score means LESS crowded.
Rules:
- Give judgement only. NEVER give a price, a cost, a margin, a percentage, a sales number, a review count, a website or a link. NEXUS checks those itself.
- Never make a health or medical claim (no cure, treat, heal, relieve, prevent).
- Short, everyday English.
- "angles": 3 marketing angles. "hooks": 3 opening lines for a short video. "audience": 1 to 4 groups of people in Singapore.
- "searchTerm": 2 to 4 plain words a shopper would type to find it.
Reply with JSON only, no other text:
{"products":[{"name":"...","niche":"...","audience":["..."],"factors":{"demand":{"score":7,"reason":"..."}, ... all 11},"angles":["...","...","..."],"hooks":["...","...","..."],"searchTerm":"..."}]}
${DATA_BLOCK_RULE}`;

function requestText(f: FiltersValue, avoid: string[]): string {
  return [
    `Niche or idea: ${f.niche || f.q || "any"}`,
    f.minPrice !== undefined || f.maxPrice !== undefined ? `Selling price range wanted (SGD): ${f.minPrice ?? 0} to ${f.maxPrice ?? "any"}` : null,
    f.saturation ? `Market should be: ${f.saturation} saturation` : null,
    f.minScore !== undefined ? `Only products likely to score ${f.minScore} or more out of 100` : null,
    avoid.length ? `Already on the list (suggest different ones): ${avoid.slice(0, 30).join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Runs one search, stores the products and the search, and returns what happened. */
export async function findProducts(user: FinderUser, workspaceId: string, rawFilters: unknown, deps: FindDeps = defaultFindDeps()): Promise<FindResult> {
  await requireFinder(user, workspaceId);
  const filters = Filters.parse(rawFilters ?? {});
  const now = deps.now || new Date();
  const today = sgToday(now);
  const record = (outcome: FindOutcome, found: number) => prisma.finderSearch.create({ data: { workspaceId, userId: user.id, filtersJson: JSON.stringify(filters), outcome, found } });

  let runtime: FinderRuntime | null = null;
  try {
    runtime = await deps.resolveProvider(workspaceId, user.id);
    // The built-in template engine is not an AI: it never suggests products.
    if (String(runtime.providerType).toUpperCase() === "DETERMINISTIC") runtime = null;
  } catch {
    runtime = null;
  }
  if (!runtime) {
    await record("NO_AI", 0);
    return { outcome: "NO_AI", found: 0, dropped: 0, productIds: [] };
  }

  const existing = await prisma.finderProduct.findMany({ where: { workspaceId }, select: { name: true }, take: 100 });
  let raw: Record<string, unknown> | null = null;
  try {
    const res = await runtime.adapter.generate(
      [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `${wrapExtract("What the seller asked for", requestText(filters, existing.map((e) => e.name)), "DOC")}\n\nWrite the JSON.` },
      ],
      { maxTokens: 7000, temperature: 0.4, timeoutMs: 120000 },
      runtime.config
    );
    raw = parseAiJson(String(res?.text || ""));
  } catch {
    raw = null;
  }
  const { products, dropped } = checkAiProducts(raw);
  if (products.length === 0) {
    await record("AI_FAILED", 0);
    return { outcome: "AI_FAILED", found: 0, dropped, productIds: [] };
  }

  const search = await record("FOUND", products.length);
  const robots = new Map<string, string | null>();
  const ids: string[] = [];
  for (const p of products) {
    const live = await liveCheck(p.searchTerm, { fetchText: deps.fetchText, today }, robots);
    const d = aiProductToDraft(p, live, today);
    const clash = await prisma.finderProduct.findUnique({ where: { workspaceId_slug: { workspaceId, slug: d.slug } }, select: { id: true, origin: true } });
    // Researched seed products are never overwritten by an AI run.
    if (clash?.origin === "SEED") continue;
    const data = {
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
      searchId: search.id,
    };
    const row = await prisma.finderProduct.upsert({
      where: { workspaceId_slug: { workspaceId, slug: d.slug } },
      create: { workspaceId, slug: d.slug, origin: "AI", createdBy: user.id, ...data },
      update: data,
    });
    ids.push(row.id);
  }
  if (ids.length !== products.length) await prisma.finderSearch.update({ where: { id: search.id }, data: { found: ids.length } });
  if (ids.length === 0) throw new FinderError("Your AI only suggested products already on your list. Try a different niche.", 409);
  return { outcome: "FOUND", found: ids.length, dropped, productIds: ids };
}
