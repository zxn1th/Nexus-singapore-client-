import { prisma } from "../../prisma";
import { connectorFetch } from "../connectors/core/http-client";
import { errorMessage } from "@/lib/error-message";

/**
 * Flat watch: the user names an HDB flat once; NEXUS looks it up on the public valuation
 * service (nexusaios.space/flat-worth, HDB resale data from data.gov.sg) and the daily brief
 * reports how the value moved. Nothing personal leaves the PC: only the flat description.
 */

const SERVER = (process.env.NEXUS_LICENSE_SERVER || "https://nexusaios.space").replace(/\/+$/, "");
const MAX_WATCHES = 10;
const LOOKUP_TIMEOUT_MS = 45000; // the service reads data.gov.sg live the first time (8-12 s)

export interface FlatRange {
  median: number;
  p25: number;
  p75: number;
  n: number;
}
export interface FlatComparable {
  month: string;
  block: string;
  street: string;
  storey: string;
  sqm: number | null;
  remainingLease: string | null;
  price: number;
}
export interface FlatValue {
  ok: true;
  label: string;
  parsed: { town: string; flatType: string; street: string | null; block: string | null };
  latestMonth: string;
  sale: { basis: "street" | "town"; windowMonths: number; range: FlatRange | null; comparables: FlatComparable[] };
  trend: Array<{ month: string; median: number; n: number }>;
  rent: { basis: "street" | "town"; windowMonths: number; range: FlatRange | null };
  asking: { amount: number; kind: "sale" | "rent"; line: string | null } | null;
  note: string;
  source: string;
}
export interface FlatQuestion {
  ok: true;
  needs: string;
}

let fetchImpl: typeof connectorFetch = connectorFetch;
/** Test hook: replaces the HTTP client (tests use a fake valuation service). */
export function setFlatFetchForTests(fn: typeof connectorFetch | null): void {
  fetchImpl = fn || connectorFetch;
}

/** One valuation from the public service. Throws with a plain message when it cannot answer. */
export async function lookupFlat(text: string): Promise<FlatValue | FlatQuestion> {
  const q = String(text || "").trim().slice(0, 300);
  if (q.length < 3) throw new Error("Describe the flat, e.g. 4-room at Blk 512 Woodlands Dr 14.");
  const res = await fetchImpl(`${SERVER}/api/beta/flat-worth?q=${encodeURIComponent(q)}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    timeoutMs: LOOKUP_TIMEOUT_MS,
    maxRetries: 1,
  });
  const data = (await res.json().catch(() => ({}))) as (FlatValue | FlatQuestion | { ok?: false }) & { message?: string };
  if (!res.ok || !data?.ok) throw new Error(data?.message || `The flat valuation service did not answer (HTTP ${res.status}).`);
  return data;
}

export const isQuestion = (v: FlatValue | FlatQuestion): v is FlatQuestion => "needs" in v;

export const money = (n: number) => `$${Math.round(n).toLocaleString("en-SG")}`;

function snapshot(value: FlatValue) {
  return {
    lastMedian: value.sale.range?.median ?? null,
    lastP25: value.sale.range?.p25 ?? null,
    lastP75: value.sale.range?.p75 ?? null,
    lastSalesN: value.sale.range?.n ?? null,
    lastRentMedian: value.rent.range?.median ?? null,
    lastLatestMonth: value.latestMonth,
    lastCheckedAt: new Date(),
  };
}

/** Saves a flat to watch (or refreshes it when the same flat is already watched). */
export async function watchFlat(workspaceId: string, userId: string, text: string) {
  const value = await lookupFlat(text);
  if (isQuestion(value)) throw new Error(value.needs);
  const count = await prisma.flatWatch.count({ where: { workspaceId } });
  const key = { workspaceId, town: value.parsed.town, flatType: value.parsed.flatType, street: value.parsed.street, block: value.parsed.block };
  const existing = await prisma.flatWatch.findFirst({ where: key });
  if (!existing && count >= MAX_WATCHES) throw new Error(`You already watch ${MAX_WATCHES} flats. Remove one first.`);
  const data = { ...key, userId, query: text.trim().slice(0, 300), label: value.label, ...snapshot(value) };
  const row = existing
    ? await prisma.flatWatch.update({ where: { id: existing.id }, data })
    : await prisma.flatWatch.create({ data });
  return { watch: row, value, alreadyWatched: Boolean(existing) };
}

export async function listWatches(workspaceId: string) {
  return prisma.flatWatch.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } });
}

/** Removes a watch by id, or by matching words of its label or query. */
export async function unwatchFlat(workspaceId: string, idOrText: string): Promise<number> {
  const needle = String(idOrText || "").trim();
  if (!needle) return 0;
  const byId = await prisma.flatWatch.deleteMany({ where: { workspaceId, id: needle } });
  if (byId.count > 0) return byId.count;
  const all = await listWatches(workspaceId);
  const words = needle.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 1);
  const hit = all.find((w) => {
    const hay = `${w.label} ${w.query} ${w.block || ""}`.toUpperCase();
    return words.length > 0 && words.every((word) => hay.includes(word));
  });
  if (!hit) return 0;
  await prisma.flatWatch.delete({ where: { id: hit.id } });
  return 1;
}

export interface FlatWatchLine {
  id: string;
  label: string;
  line: string;
  median: number | null;
  change: number | null;
}

/** One plain line per watched flat, with the move since the last check; the snapshot is then updated. */
export async function refreshWatches(workspaceId: string): Promise<FlatWatchLine[]> {
  const watches = await listWatches(workspaceId);
  const out: FlatWatchLine[] = [];
  for (const w of watches) {
    try {
      const value = await lookupFlat(w.query);
      if (isQuestion(value)) {
        out.push({ id: w.id, label: w.label, line: `${w.label}: ${value.needs}`, median: null, change: null });
        continue;
      }
      const median = value.sale.range?.median ?? null;
      const change = median != null && w.lastMedian != null ? median - w.lastMedian : null;
      const latest = value.sale.comparables[0];
      const parts = [
        median != null ? `${money(median)} (middle of ${value.sale.range!.n} sales${value.sale.basis === "town" ? " in the town" : " on the street"})` : "no recent sales",
      ];
      if (change != null && change !== 0) parts.push(`${change > 0 ? "up" : "down"} ${money(Math.abs(change))} since ${w.lastCheckedAt ? w.lastCheckedAt.toISOString().slice(0, 10) : "the last check"}`);
      else if (change === 0) parts.push("unchanged since the last check");
      if (latest && value.latestMonth !== w.lastLatestMonth) parts.push(`new sale: Blk ${latest.block} ${latest.storey} at ${money(latest.price)}`);
      if (value.rent.range) parts.push(`rent about ${money(value.rent.range.median)}/month`);
      out.push({ id: w.id, label: w.label, line: `${w.label}: ${parts.join("; ")}.`, median, change });
      await prisma.flatWatch.update({ where: { id: w.id }, data: snapshot(value) });
    } catch (err) {
      out.push({ id: w.id, label: w.label, line: `${w.label}: couldn't check this morning (${errorMessage(err, "no answer")}).`, median: null, change: null });
    }
  }
  return out;
}
