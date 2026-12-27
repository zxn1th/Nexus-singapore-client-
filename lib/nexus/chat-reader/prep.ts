import type { ChatMessage } from "./parser";
import { inWeek, sgMoment } from "./week";
import { buildNameMap, makeRedactor, type NameMap } from "./redact";

/**
 * Gets one week of a chat ready for the AI, all on this PC: keeps the week, drops repeats,
 * pseudonymises, and cuts the text into chunks. The safety word list only orders the chunks
 * and marks likely safety lines with "*"; every message of the week is still sent.
 * Pure code.
 */

export const SAFETY_WORDS = [
  "accident", "alarm", "barricade", "block", "broken", "burn", "cable", "chemical", "collapse", "confined",
  "crack", "crane", "cut", "damaged", "danger", "defect", "electric", "emergency", "evacuate", "excavation",
  "expired", "explosion", "extinguisher", "fall", "fell", "fire", "first aid", "fume", "gas", "guard rail",
  "guardrail", "harness", "hazard", "helmet", "hospital", "hot work", "hurt", "incident", "injur", "inspect",
  "ladder", "leak", "lifting", "lifeline", "loose", "mc ", "missing", "near miss", "open edge", "permit",
  "ppe", "rigging", "risk", "safety", "scaffold", "shock", "slip", "smoke", "spill", "stop work",
  "trip", "unsafe", "warning", "wsh", "mom ", "toolbox", "lta", "bca", "flood", "sling", "gondola", "trench",
];

export const CHUNK_CHARS = 12000;
const MAX_MESSAGE_CHARS = 2000;

/** Whether a message probably talks about safety (used to order the work, not to filter). */
export function looksSafety(text: string): boolean {
  const lower = ` ${text.toLowerCase()} `;
  return SAFETY_WORDS.some((w) => lower.includes(w));
}

/** The week's messages, oldest first, without system lines and without exact repeats. */
export function weekMessages(messages: ChatMessage[], weekStart: string): ChatMessage[] {
  const seen = new Set<string>();
  const out: ChatMessage[] = [];
  for (const m of messages) {
    if (m.system || !inWeek(m.at, weekStart)) continue;
    const key = `${m.at.getTime()}|${m.sender}|${m.text}|${m.attachment?.fileName ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime() || a.index - b.index);
}

export interface PreparedLine {
  /** The reference number the AI quotes as evidence. */
  ref: number;
  message: ChatMessage;
  likelySafety: boolean;
  /** "[#12 Mon 17 Nov, 8:15 am] Person A: ..." with names and numbers replaced. */
  line: string;
}

export interface PreparedChunk {
  lines: PreparedLine[];
  text: string;
  safetyHits: number;
}

export interface PreparedWeek {
  names: NameMap;
  redact: (text: string) => string;
  lines: PreparedLine[];
  chunks: PreparedChunk[];
  likelySafety: number;
  /** Characters that will be sent as text (chunks only, photos not counted). */
  textChars: number;
}

function describeAttachment(m: ChatMessage): string {
  if (!m.attachment) return "";
  const k = m.attachment.kind;
  if (k === "photo") return "[photo] ";
  if (k === "omitted") return "[media left out of the export] ";
  return `[${k}, not read] `;
}

/** Builds the pseudonymised lines and the chunks for one week. */
export function prepareWeek(week: ChatMessage[], chunkChars = CHUNK_CHARS): PreparedWeek {
  const names = buildNameMap(week.map((m) => m.sender));
  const redact = makeRedactor(names);
  const lines: PreparedLine[] = week.map((m, i) => {
    const likely = looksSafety(m.text);
    const who = m.sender ? names.toPseudonym.get(m.sender) : "Someone";
    const body = redact(m.text).replace(/\s*\n\s*/g, " / ").slice(0, MAX_MESSAGE_CHARS);
    return { ref: i + 1, message: m, likelySafety: likely, line: `${likely ? "*" : ""}[#${i + 1} ${sgMoment(m.at)}] ${who}: ${describeAttachment(m)}${body}` };
  });
  const chunks: PreparedChunk[] = [];
  let current: PreparedLine[] = [];
  let size = 0;
  const close = () => {
    if (current.length === 0) return;
    chunks.push({ lines: current, text: current.map((l) => l.line).join("\n"), safetyHits: current.filter((l) => l.likelySafety).length });
    current = [];
    size = 0;
  };
  for (const l of lines) {
    if (size + l.line.length + 1 > chunkChars && current.length > 0) close();
    current.push(l);
    size += l.line.length + 1;
  }
  close();
  // Chunks with more likely-safety lines go first, so a stopped run has done the important part.
  const ordered = chunks.map((c, i) => ({ c, i })).sort((x, y) => y.c.safetyHits - x.c.safetyHits || x.i - y.i).map((x) => x.c);
  return {
    names,
    redact,
    lines,
    chunks: ordered,
    likelySafety: lines.filter((l) => l.likelySafety).length,
    textChars: ordered.reduce((n, c) => n + c.text.length, 0),
  };
}

/** The pseudonymised text around a photo: two messages before and after it. */
export function photoContext(prepared: PreparedWeek, ref: number, around = 2): string {
  const at = ref - 1;
  return prepared.lines
    .slice(Math.max(0, at - around), Math.min(prepared.lines.length, at + around + 1))
    .map((l) => l.line)
    .join("\n");
}

/** Photos to read for a photos setting. "near" keeps photos within two messages of a likely safety line. */
export function photosToRead(prepared: PreparedWeek, mode: "all" | "near" | "none"): PreparedLine[] {
  if (mode === "none") return [];
  const photos = prepared.lines.filter((l) => l.message.attachment?.kind === "photo" && l.message.attachment.fileName);
  if (mode === "all") return photos;
  return photos.filter((p) => prepared.lines.slice(Math.max(0, p.ref - 3), p.ref + 2).some((l) => l.likelySafety));
}
