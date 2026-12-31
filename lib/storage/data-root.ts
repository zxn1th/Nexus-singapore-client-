import path from "node:path";

/** Hosted servers mount a private volume outside the replaceable app. Desktop
 * upgrades preserve the existing runtime/data directory and its legacy paths. */
export function dataRoot(): string {
  const root = process.env.NEXUS_DATA_DIR;
  if (!root) return path.join(process.cwd(), "data");
  if (!path.isAbsolute(root)) throw new Error("NEXUS_DATA_DIR must be an absolute path.");
  const resolved = path.resolve(root);
  const fromPublic = path.relative(path.join(process.cwd(), "public"), resolved);
  if (resolved === path.parse(resolved).root ||
      (!path.isAbsolute(fromPublic) && fromPublic !== ".." && !fromPublic.startsWith(".." + path.sep))) {
    throw new Error("Use a private NEXUS_DATA_DIR outside the public directory.");
  }
  return resolved;
}
