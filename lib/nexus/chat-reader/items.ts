import { z } from "zod";

/**
 * The shape the AI must answer in, and how an answer becomes safety items. Anything that does
 * not fit the shape, or that does not point at real messages of the chunk it came from, is
 * dropped. Pure code.
 */

export const ITEM_TYPES = ["hazard", "near_miss", "defect", "instruction", "follow_up", "other"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export const ITEM_STATUSES = ["open", "closed", "unclear"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  hazard: "Hazards",
  near_miss: "Near misses",
  defect: "Defects",
  instruction: "Instructions",
  follow_up: "Follow-ups",
  other: "Other",
};

const short = (max: number) => z.string().trim().max(max * 2).transform((s) => s.slice(0, max));

const AiItem = z.object({
  type: z.enum(ITEM_TYPES),
  what: short(400).pipe(z.string().min(3)),
  where: short(160).optional().nullable(),
  when: short(80).optional().nullable(),
  raised_by: short(20).optional().nullable(),
  status: z.enum(ITEM_STATUSES).catch("unclear"),
  evidence: z.object({ refs: z.array(z.coerce.number().int().positive()).min(1).max(20) }),
  photo_description: short(300).optional().nullable(),
  reminder_for_owner: z.boolean().optional().default(false),
  action: short(240).optional().nullable(),
});
export type AiItem = z.infer<typeof AiItem>;

/** Pulls the JSON object out of a reply (it may be wrapped in a code fence). */
function jsonPart(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export interface ReadAnswer {
  items: AiItem[];
  /** Items that did not fit the shape or had no real evidence. */
  dropped: number;
  /** False when the reply was not the JSON asked for at all. */
  understood: boolean;
}

/** Checks an AI reply. `validRefs` are the message numbers that were in the request. */
export function readAnswer(text: string, validRefs: Set<number>): ReadAnswer {
  const data = jsonPart(text);
  const list = data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : null;
  if (!list) return { items: [], dropped: 0, understood: false };
  const items: AiItem[] = [];
  let dropped = 0;
  for (const raw of list.slice(0, 100)) {
    const parsed = AiItem.safeParse(raw);
    if (!parsed.success) {
      dropped += 1;
      continue;
    }
    const refs = parsed.data.evidence.refs.filter((r) => validRefs.has(r));
    if (refs.length === 0) {
      dropped += 1;
      continue;
    }
    items.push({ ...parsed.data, evidence: { refs } });
  }
  return { items, dropped: dropped + Math.max(0, list.length - 100), understood: true };
}

const STOP = new Set(["the", "a", "an", "at", "on", "in", "of", "to", "and", "or", "is", "was", "are", "for", "with", "not", "no", "be", "has", "have", "this", "that", "level", "near"]);

/** Plain words of an issue, used to spot the same issue again in a later week. */
export function matchKey(type: string, what: string, place: string | null | undefined): string {
  const words = `${place || ""} ${what}`
    .toLowerCase()
    .replace(/person [a-z]{1,3}\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w));
  return `${type}|${[...new Set(words)].sort().join(" ")}`;
}

/** How alike two match keys are, from 0 to 1 (shared words / all words). Different types never match. */
export function similarity(a: string, b: string): number {
  const [ta, wa] = a.split("|");
  const [tb, wb] = b.split("|");
  if (ta !== tb) return 0;
  const sa = new Set((wa || "").split(" ").filter(Boolean));
  const sb = new Set((wb || "").split(" ").filter(Boolean));
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const w of sa) if (sb.has(w)) shared += 1;
  return shared / (sa.size + sb.size - shared);
}

/** Two items are the same issue when they are the same type in the same group and share most words. */
export const SAME_ISSUE = 0.5;
