import type { Artifact } from "../types";
import { writeArtifact } from "../artifact-store";

export interface ArtifactFileSpec {
  name: string;
  type: string;
  content: string;
}

export function persistSocialArtifacts(userId: string, artifacts: ArtifactFileSpec[]): Artifact[] {
  return artifacts.map(({ name, type, content }) => ({
    ...writeArtifact(userId, name, content),
    type,
    content,
    verified: true,
  }));
}
