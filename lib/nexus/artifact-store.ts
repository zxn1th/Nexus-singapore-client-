import { dataRoot } from "@/lib/storage/data-root";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * Where files made by NEXUS (reports, plans, decks) are kept. They used to be written into
 * public/artifacts, which the web server hands to anyone without a sign-in. They now live in
 * data/artifacts. New files are kept under their generating account. Unowned legacy files
 * are preserved for local recovery and cannot be served through the download route.
 */

function legacyDir(): string {
  return path.join(process.cwd(), "public", "artifacts");
}

export function artifactsDir(): string {
  return path.join(dataRoot(), "artifacts");
}

/** A file name with no folders in it and only plain characters; null when nothing usable is left. */
export function safeArtifactName(raw: unknown): string | null {
  const base = path
    .basename(String(raw ?? "").replace(/\\/g, "/"))
    .replace(/[^a-zA-Z0-9_.-]/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 150);
  return base ? base : null;
}

let legacyMoved = false;

/**
 * Makes the folder and, once per start, moves any files left in the old public folder. A file is
 * only removed from the old folder after it is safely in the new one; if a different file already
 * has that name, the old one is kept under a new name instead of being lost.
 */
export function ensureArtifactsDir(): string {
  const dir = artifactsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (legacyMoved) return dir;
  legacyMoved = true;
  try {
    const legacy = legacyDir();
    if (fs.existsSync(legacy)) {
      for (const entry of fs.readdirSync(legacy, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const name = safeArtifactName(entry.name);
        if (!name) continue;
        const from = path.join(legacy, entry.name);
        let to = path.join(dir, name);
        if (fs.existsSync(to) && !fs.readFileSync(to).equals(fs.readFileSync(from))) {
          to = path.join(dir, `old-${Date.now()}-${name}`.slice(0, 180));
        }
        if (!fs.existsSync(to)) fs.copyFileSync(from, to);
        if (fs.existsSync(to)) fs.rmSync(from, { force: true });
      }
    }
  } catch {
    // Moving old files is a clean-up; a failure must not stop new files being saved.
  }
  return dir;
}

function accountDirectory(userId: string): string {
  if (!userId) throw new Error("An artifact needs an owning account.");
  return path.join(artifactsDir(), "accounts", Buffer.from(userId).toString("base64url"));
}

export function writeArtifact(userId: string, name: string, content: string) {
  const safeName = safeArtifactName(name);
  if (!safeName || !content.length) throw new Error("A generated artifact requires a file name and content.");

  ensureArtifactsDir();
  const dir = accountDirectory(userId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = `${randomUUID()}--${safeName}`;
  fs.writeFileSync(path.join(dir, id), content, { encoding: "utf8", flag: "wx", mode: 0o600 });
  return { name: safeName, sizeBytes: Buffer.byteLength(content, "utf8"), url: `/artifacts/${id}` };
}

export function artifactPath(userId: string, id: string): { name: string; full: string } | null {
  const match = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}--([a-zA-Z0-9_.-]{1,150})$/.exec(id);
  const name = match?.[1];
  if (!name || name !== safeArtifactName(name)) return null;
  const full = path.join(accountDirectory(userId), id);
  try {
    return fs.lstatSync(full).isFile() ? { name, full } : null;
  } catch {
    return null;
  }
}
