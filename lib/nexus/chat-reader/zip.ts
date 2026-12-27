import fs from "node:fs";
import zlib from "node:zlib";

/**
 * A careful reader for WhatsApp export .zip files, with no outside packages. It reads the zip's
 * table of contents, refuses files that try tricks (paths that climb out of a folder, links,
 * passwords, huge "zip bomb" sizes), and reads single entries into memory with a size cap.
 * Nothing is ever written to disk under a name taken from the zip.
 */

export const MAX_EXPORT_BYTES = 500 * 1024 * 1024; // one export file
export const MAX_PHOTOS = 2000; // photos in one export file
export const MAX_ENTRIES = 10000;
export const MAX_CHAT_TEXT_BYTES = 50 * 1024 * 1024; // the chat .txt once unpacked
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // one photo once unpacked
export const MAX_TOTAL_UNPACKED = 2 * 1024 * 1024 * 1024; // all entries together, as the zip declares them
const MAX_RATIO = 200; // unpacked size / packed size for one entry

export class ZipSafetyError extends Error {
  statusCode = 400;
}

export interface ZipEntry {
  name: string;
  method: number;
  packedSize: number;
  size: number;
  localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

function readAt(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  const got = fs.readSync(fd, buf, 0, length, position);
  return got === length ? buf : buf.subarray(0, got);
}

/** True when an entry name could point outside the folder it is unpacked into. */
export function unsafeEntryName(name: string): boolean {
  if (!name || name.includes("\0")) return true;
  const n = name.replace(/\\/g, "/");
  if (n.startsWith("/") || /^[A-Za-z]:/.test(n)) return true;
  return n.split("/").some((part) => part === "..");
}

/** Reads and checks the table of contents. Throws ZipSafetyError for anything unsafe. */
export function listZip(filePath: string): ZipEntry[] {
  const fd = fs.openSync(filePath, "r");
  try {
    const size = fs.fstatSync(fd).size;
    if (size > MAX_EXPORT_BYTES) throw new ZipSafetyError("This file is bigger than 500 MB. Export one week at a time.");
    if (size < 22) throw new ZipSafetyError("This zip file is empty or broken.");
    const tailLen = Math.min(size, 22 + 65535);
    const tail = readAt(fd, size - tailLen, tailLen);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new ZipSafetyError("This zip uses a large-file format NEXUS does not read. Export one week at a time.");
    if (count > MAX_ENTRIES) throw new ZipSafetyError("This zip holds too many files. Export one week at a time.");
    if (cdOffset + cdSize > size) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
    const cd = readAt(fd, cdOffset, cdSize);
    const entries: ZipEntry[] = [];
    let at = 0;
    let total = 0;
    for (let i = 0; i < count; i += 1) {
      if (at + 46 > cd.length || cd.readUInt32LE(at) !== CEN_SIG) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
      const madeBy = cd.readUInt16LE(at + 4) >> 8;
      const flags = cd.readUInt16LE(at + 8);
      const method = cd.readUInt16LE(at + 10);
      const packedSize = cd.readUInt32LE(at + 20);
      const entrySize = cd.readUInt32LE(at + 24);
      const nameLen = cd.readUInt16LE(at + 28);
      const extraLen = cd.readUInt16LE(at + 30);
      const commentLen = cd.readUInt16LE(at + 32);
      const external = cd.readUInt32LE(at + 38);
      const localOffset = cd.readUInt32LE(at + 42);
      const name = cd.toString("utf8", at + 46, at + 46 + nameLen);
      at += 46 + nameLen + extraLen + commentLen;
      if (unsafeEntryName(name)) throw new ZipSafetyError("This zip contains a file path that points outside its folder. NEXUS will not open it.");
      if (madeBy === 3 && ((external >>> 16) & S_IFMT) === S_IFLNK) throw new ZipSafetyError("This zip contains a link to another place on the computer. NEXUS will not open it.");
      if (flags & 0x1) throw new ZipSafetyError("This zip is password protected. Export the chat again without a password.");
      if (packedSize === 0xffffffff || entrySize === 0xffffffff) throw new ZipSafetyError("This zip uses a large-file format NEXUS does not read. Export one week at a time.");
      // A packed size or offset past the end of the file is a lie (and would make NEXUS reserve that much memory).
      if (localOffset + packedSize > size) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
      if (name.endsWith("/")) continue; // a folder
      total += entrySize;
      if (total > MAX_TOTAL_UNPACKED) throw new ZipSafetyError("This zip unpacks to far more data than it holds, which is how harmful zips work. NEXUS will not open it.");
      if (entrySize > 1024 * 1024 && packedSize > 0 && entrySize / packedSize > MAX_RATIO) {
        throw new ZipSafetyError("This zip unpacks to far more data than it holds, which is how harmful zips work. NEXUS will not open it.");
      }
      entries.push({ name, method, packedSize, size: entrySize, localOffset });
    }
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

/** Reads one entry into memory, never more than `maxBytes` (and never more than it declared). */
export function readZipEntry(filePath: string, entry: ZipEntry, maxBytes: number): Buffer {
  if (entry.size > maxBytes) throw new ZipSafetyError("A file inside the zip is too big to read.");
  const fd = fs.openSync(filePath, "r");
  try {
    const head = readAt(fd, entry.localOffset, 30);
    if (head.length < 30 || head.readUInt32LE(0) !== LOC_SIG) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
    const start = entry.localOffset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    if (start + entry.packedSize > fs.fstatSync(fd).size) throw new ZipSafetyError("This zip file is cut short. Export the chat again.");
    const packed = readAt(fd, start, entry.packedSize);
    if (packed.length !== entry.packedSize) throw new ZipSafetyError("This zip file is cut short. Export the chat again.");
    if (entry.method === 0) {
      if (packed.length !== entry.size) throw new ZipSafetyError("This zip file is broken. Export the chat again.");
      return packed;
    }
    if (entry.method !== 8) throw new ZipSafetyError("A file inside the zip uses a packing method NEXUS does not read.");
    try {
      // The cap is what the entry declared: an entry that unpacks to more is refused.
      const out = zlib.inflateRawSync(packed, { maxOutputLength: Math.max(1, entry.size) });
      if (out.length !== entry.size) throw new ZipSafetyError("A file inside the zip is not the size it says. NEXUS will not open it.");
      return out;
    } catch (err) {
      if (err instanceof ZipSafetyError) throw err;
      throw new ZipSafetyError("A file inside the zip is broken or bigger than it says. NEXUS will not open it.");
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** The chat text inside an export: "_chat.txt" (iPhone) or "WhatsApp Chat with ....txt" (Android). */
export function findChatEntry(entries: ZipEntry[]): ZipEntry | null {
  const texts = entries.filter((e) => /\.txt$/i.test(e.name));
  if (texts.length === 0) return null;
  const base = (e: ZipEntry) => e.name.split("/").pop() || e.name;
  return (
    texts.find((e) => base(e).toLowerCase() === "_chat.txt") ||
    texts.find((e) => /^whatsapp chat/i.test(base(e))) ||
    [...texts].sort((a, b) => b.size - a.size)[0]
  );
}

/** Index of the entries by their file name alone (WhatsApp names attachments by name only). */
export function entriesByBaseName(entries: ZipEntry[]): Map<string, ZipEntry> {
  const map = new Map<string, ZipEntry>();
  for (const e of entries) map.set((e.name.split("/").pop() || e.name).toLowerCase(), e);
  return map;
}
