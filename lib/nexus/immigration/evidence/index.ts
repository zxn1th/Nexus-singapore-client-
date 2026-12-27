import path from "node:path";
import { createDriveStore } from "./drive";
import { createLocalStore, opaque, type CaseStore } from "./local";

export { syntheticFixtures } from "./fixtures";
export { compareEvidence, extractFacts, type EvidenceFact, type EvidencePage, type EvidenceFinding } from "./rules";
export { scanAndExtract, MAX_EVIDENCE_BYTES } from "./scan";
export { createLocalStore, type CaseStore } from "./local";

/** Called only after the current staff action or upload grant is authorized. */
export function createCaseStore(root: string, workspaceId: string, caseId: string): CaseStore {
  const scope = opaque(workspaceId, caseId);
  switch (process.env.NEXUS_CASE_STORAGE || "local") {
    case "local": return createLocalStore(path.join(root, "originals", scope));
    case "drive": return createDriveStore({
      journalDirectory: path.join(root, "drive-ids"),
      workspaceId,
      caseId,
      consent: process.env.NEXUS_CASE_DRIVE_CONSENT,
      expectedWorkspace: process.env.NEXUS_CASE_DRIVE_WORKSPACE,
      folderId: process.env.NEXUS_CASE_DRIVE_ROOT,
      owner: process.env.NEXUS_CASE_DRIVE_OWNER,
      token: process.env.NEXUS_CASE_DRIVE_TOKEN,
    });
    default: throw new Error("Choose local or Drive storage.");
  }
}
