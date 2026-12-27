import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { prisma } from "@/lib/prisma";
import { workspaceActor, caseAccess } from "@/lib/nexus/immigration/policy";
import ImmigrationClient from "@/components/nexus/immigration/ImmigrationClient";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export default async function Cases({
  params,
}: {
  params: Promise<{ workspaceId: string; caseId?: string }>;
}) {
  const user = await requireUser();
  const { workspaceId, caseId } = await params;
  try {
    await workspaceActor(user.id, workspaceId, !caseId);
    if (caseId) await caseAccess(prisma, { workspaceId, caseId }, user.id);
  } catch {
    notFound();
  }
  return <ImmigrationClient workspaceId={workspaceId} initialCaseId={caseId} />;
}
