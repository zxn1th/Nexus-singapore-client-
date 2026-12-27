import fs from "node:fs";
import path from "node:path";
import { Artifact } from "../types";
import { ensureArtifactsDir, safeArtifactName } from "../artifact-store";

export interface ArtifactFileSpec {
  name: string;
  type: string;
  content: string;
}

/**
 * Saves and validates genuine deliverable files in the private artifacts folder (artifact-store.ts).
 * Returns validated Artifact metadata for Result Window rendering and direct download.
 */
export function persistSocialArtifacts(artifacts: ArtifactFileSpec[]): Artifact[] {
  const artifactsDir = ensureArtifactsDir();

  const results: Artifact[] = [];

  for (const art of artifacts) {
    const safeName = safeArtifactName(art.name);
    if (!safeName) throw new Error("A generated file had a name that cannot be used.");
    const filePath = path.join(artifactsDir, safeName);

    // 1. Write genuine file content
    fs.writeFileSync(filePath, art.content, "utf8");

    // 2. Validate existence and non-zero size
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error(`Failed to validate generated artifact file: ${safeName}`);
    }

    results.push({
      name: safeName,
      type: art.type,
      sizeBytes: stat.size,
      url: `/artifacts/${safeName}`,
      verified: true,
      content: art.content,
    });
  }

  return results;
}
