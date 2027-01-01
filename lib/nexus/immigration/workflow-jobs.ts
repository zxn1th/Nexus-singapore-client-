import type { Scope, Tx } from "./policy";

export type WorkflowKind = "PREPARE_INTAKE" | "FOLLOWUP_DUE" | "PREPARE_REMINDER" | "PREPARE_PACK";
export const jobLabels: Record<WorkflowKind, string> = {
  PREPARE_INTAKE: "Prepare intake request",
  FOLLOWUP_DUE: "Check for outstanding documents",
  PREPARE_REMINDER: "Prepare follow-up draft",
  PREPARE_PACK: "Prepare review pack",
};

export async function enqueueWorkflow(db: Tx, scope: Scope, revision: number, kind: WorkflowKind, dueAt = new Date(), cycle = "") {
  const key = { ...scope, revision, kind, cycle };
  await db.caseWorkflowJob.upsert({
    where: { workspaceId_caseId_revision_kind_cycle: key },
    create: { ...key, dueAt },
    update: {},
  });
}
