import fs from "node:fs";
import path from "node:path";

/**
 * Where files made by NEXUS (reports, plans, decks) are kept. They used to be written into
 * public/artifacts, which the web server hands to anyone without a sign-in. They now live in
 * data/artifacts and are only served by app/artifacts/[name]/route.ts to a signed-in person,
 * always as a download, never as a page that runs inside NEXUS.
 */

function legacyDir(): string {
  return path.join(process.cwd(), "public", "artifacts");
}

export function artifactsDir(): string {
  return path.join(process.cwd(), "data", "artifacts");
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
  fs.mkdirSync(dir, { recursive: true });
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

/** The full path of a saved file, or null when the name is unsafe or the file is missing. */
export function artifactPath(name: unknown): string | null {
  const safe = safeArtifactName(name);
  if (!safe) return null;
  const dir = ensureArtifactsDir();
  const full = path.join(dir, safe);
  if (path.dirname(full) !== dir) return null;
  try {
    return fs.statSync(full).isFile() ? full : null;
  } catch {
    return null;
  }
}
