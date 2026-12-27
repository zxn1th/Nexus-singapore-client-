import { createHash, randomUUID } from "node:crypto";
import { constants as flags } from "node:fs";
import { link, lstat, mkdir, open, unlink } from "node:fs/promises";
import path from "node:path";
import { MAX_EVIDENCE_BYTES } from "./scan";

export interface CaseStore {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  providerId(key: string): Promise<string>;
}

export function opaque(...parts: string[]): string {
  if (!parts.every(part => /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,159}$/.test(part))) {
    throw new Error("Invalid storage identifier.");
  }
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export class MissingObject extends Error {
  constructor() { super("The private file is unavailable."); }
}
export class DifferentContent extends Error {
  constructor() { super("A different file already uses that reference."); }
}

function codeOf(e: unknown) {
  return e instanceof Error && "code" in e ? e.code : undefined;
}

/** Flat, opaque paths and no in-place replacement. The owner controls the private directory. */
export function createLocalStore(root: string): CaseStore {
  if (!path.isAbsolute(root)) throw new Error("Configure an absolute private storage directory.");
  const file = (key: string) => path.join(root, opaque(key));
  async function ensureRoot() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const stat = await lstat(root);
    if (!stat.isDirectory() || (process.platform !== "win32" && (stat.mode & 0o077))) {
      throw new Error("Use a private directory accessible only to the application owner.");
    }
  }
  async function get(key: string): Promise<Buffer> {
    try {
      await ensureRoot();
      const handle = await open(file(key), flags.O_RDONLY | (flags.O_NOFOLLOW ?? 0));
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > MAX_EVIDENCE_BYTES) throw new Error();
        return await handle.readFile();
      } finally { await handle.close(); }
    } catch (e) {
      if (codeOf(e) === "ENOENT") throw new MissingObject();
      throw new Error("Cannot read private storage. Check file permissions.");
    }
  }
  async function put(key: string, bytes: Buffer) {
    if (bytes.length < 1 || bytes.length > MAX_EVIDENCE_BYTES) throw new Error("Invalid private file size.");
    const target = file(key);
    const temp = path.join(root, randomUUID() + ".pending");
    try {
      await ensureRoot();
      const handle = await open(temp, "wx", 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally { await handle.close(); }
      try {
        await link(temp, target); // Atomic create-if-absent, including concurrent processes.
      } catch (e) {
        if (codeOf(e) !== "EEXIST") throw e;
      }
      if (!(await get(key)).equals(bytes)) throw new DifferentContent();
      if (process.platform !== "win32") {
        const directory = await open(root, "r");
        try { await directory.sync(); } finally { await directory.close(); }
      }
    } catch (e) {
      if (e instanceof DifferentContent) throw e;
      throw new Error("Cannot save to private storage. Check permissions and free space.");
    } finally { await unlink(temp).catch(() => undefined); }
  }
  async function remove(key: string) {
    try { await ensureRoot(); await unlink(file(key)); }
    catch (e) {
      if (codeOf(e) !== "ENOENT") throw new Error("Could not remove a private file.");
    }
  }
  return { get, put, remove, providerId: async key => { await get(key); return key; } };
}
