import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { readSetupProgress, updateSetupProgress } from "@/lib/ai/setup-progress.store";
import { MAX_BUSINESS_LINE, TOUR_STEP_IDS, countDone } from "@/lib/ai/setup-tour";
import { trackTourProgress } from "@/lib/nexus/telemetry/client";

export const runtime = "nodejs";

const PatchSchema = z.object({
  complete: z.array(z.enum(TOUR_STEP_IDS)).max(TOUR_STEP_IDS.length).optional(),
  businessLine: z.string().max(MAX_BUSINESS_LINE * 2).optional(),
});

export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const progress = readSetupProgress(workspaceId);
    return json({ progress, done: countDone(progress), total: TOUR_STEP_IDS.length });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN", "MANAGER", "MEMBER"]);
    const patch = PatchSchema.parse(await readJson(request));
    const before = readSetupProgress(workspaceId);
    const progress = updateSetupProgress(workspaceId, patch);
    trackTourProgress(before, progress);
    return json({ progress, done: countDone(progress), total: TOUR_STEP_IDS.length });
  } catch (error) {
    return failure(error);
  }
}
