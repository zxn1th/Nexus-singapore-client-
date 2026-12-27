import { cleanLine, detectDateOrder, detectLayout, headerMoment, matchHeader, type DateOrder, type HeaderParts, type LayoutId } from "./layout";

/**
 * Reads the text of a WhatsApp "Export chat" file into messages. It never guesses silently:
 * lines it cannot place are counted and shown to the user as "lines not understood".
 * Pure code (no server imports). Message text must never be logged.
 */

export type AttachmentKind = "photo" | "video" | "audio" | "pdf" | "sticker" | "other" | "omitted";

export interface ChatAttachment {
  kind: AttachmentKind;
  /** The file name inside the export ("IMG-20261117-WA0003.jpg"); empty when media was left out. */
  fileName: string;
}

export interface ChatMessage {
  /** Position in the file, from 0. */
  index: number;
  at: Date;
  /** The sender as written in the export (a name or a phone number). Null for system lines. */
  sender: string | null;
  text: string;
  system: boolean;
  attachment: ChatAttachment | null;
}

export interface ParsedChat {
  layout: LayoutId;
  dateOrder: DateOrder;
  dateOrderAssumed: boolean;
  messages: ChatMessage[];
  /** Non-empty lines that were not a message, a continuation of one, or a known system line. */
  linesNotUnderstood: number;
  systemLines: number;
}

export class ChatParseError extends Error {
  statusCode = 400;
}

const PHOTO_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif", "heic", "heif"]);
const VIDEO_EXT = new Set(["mp4", "3gp", "mov", "mkv", "avi", "webm"]);
const AUDIO_EXT = new Set(["opus", "ogg", "m4a", "aac", "mp3", "amr", "wav"]);

/** What kind of file a name is, by its extension and WhatsApp's name prefixes. */
export function attachmentKind(fileName: string): AttachmentKind {
  const base = fileName.split(/[\\/]/).pop() || fileName;
  const ext = base.split(".").pop()?.toLowerCase() || "";
  if (/^STK-/i.test(base) || /-STICKER-/i.test(base)) return "sticker";
  if (PHOTO_EXT.has(ext)) return "photo";
  if (VIDEO_EXT.has(ext)) return "video";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  return "other";
}

// "IMG-20261117-WA0003.jpg (file attached)" (Android) and "<attached: 00000012-PHOTO-2026-11-17-08-15-22.jpg>" (iPhone).
const ANDROID_ATTACHED = /^(.+?\.[A-Za-z0-9]{2,5}) \(file attached\)\s*(?:\n([\s\S]*))?$/;
const IOS_ATTACHED = /^<attached: ([^>]+)>\s*(?:\n([\s\S]*))?$/;
// Exports made "without media".
const OMITTED = /^(?:<Media omitted>|(image|video|audio|sticker|GIF|document) omitted)$/i;

/** Splits an attachment marker from a message's text. */
export function readAttachment(text: string): { attachment: ChatAttachment | null; text: string } {
  const trimmed = text.trim();
  const android = ANDROID_ATTACHED.exec(trimmed);
  if (android) return { attachment: { kind: attachmentKind(android[1]), fileName: android[1].trim() }, text: (android[2] || "").trim() };
  const ios = IOS_ATTACHED.exec(trimmed);
  if (ios) return { attachment: { kind: attachmentKind(ios[1]), fileName: ios[1].trim() }, text: (ios[2] || "").trim() };
  const omitted = OMITTED.exec(trimmed);
  if (omitted) return { attachment: { kind: "omitted", fileName: "" }, text: "" };
  return { attachment: null, text };
}

/** "Name: message" -> [name, message]. System lines (no sender) give null. */
export function splitSender(rest: string): [string, string] | null {
  const at = rest.indexOf(": ");
  if (at <= 0 || at > 80) {
    // A message whose whole text is empty ends with ":" and nothing after it.
    if (rest.endsWith(":") && rest.length <= 81 && !rest.slice(0, -1).includes(": ")) return [rest.slice(0, -1).trim(), ""];
    return null;
  }
  return [rest.slice(0, at).trim(), rest.slice(at + 2)];
}

/** Reads a whole export. Throws ChatParseError when nothing in it looks like a WhatsApp chat. */
export function parseChat(raw: string): ParsedChat {
  const lines = raw.replace(/^﻿/, "").split(/\n/);
  const guess = detectLayout(lines);
  if (!guess) throw new ChatParseError("This file does not look like a WhatsApp chat export. Use Export chat in WhatsApp and pick the .zip or .txt it makes.");

  const headers: Array<HeaderParts | null> = lines.map((l) => matchHeader(guess.layout, l));
  const order = detectDateOrder(headers.filter((h): h is HeaderParts => h !== null));
  if (order.conflict) throw new ChatParseError("The dates in this file are written in two different ways, so NEXUS cannot read them safely. Export the chat again from one phone or PC.");

  const messages: ChatMessage[] = [];
  let notUnderstood = 0;
  let systemLines = 0;
  let current: { at: Date; sender: string | null; text: string; system: boolean } | null = null;

  const flush = () => {
    if (!current) return;
    if (current.system) {
      systemLines += 1;
    } else {
      const { attachment, text } = readAttachment(current.text);
      messages.push({ index: messages.length, at: current.at, sender: current.sender, text, system: false, attachment });
    }
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const header = headers[i];
    if (header) {
      const at = headerMoment(header, order.order);
      if (!at) {
        flush();
        notUnderstood += 1;
        continue;
      }
      flush();
      const parts = splitSender(header.rest);
      current = parts ? { at, sender: parts[0], text: parts[1], system: false } : { at, sender: null, text: header.rest, system: true };
      continue;
    }
    const line = cleanLine(lines[i]);
    if (current) {
      // A line without a date carries on the message above it.
      if (!current.system) current.text += `\n${line}`;
      continue;
    }
    if (line.trim()) notUnderstood += 1;
  }
  flush();

  return {
    layout: guess.layout,
    dateOrder: order.order,
    dateOrderAssumed: order.assumed,
    messages: messages.map((m) => ({ ...m, text: m.text.replace(/\s+$/g, "") })),
    linesNotUnderstood: notUnderstood,
    systemLines,
  };
}
