import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { getReelSettings } from "@/lib/nexus/reels/scheduler";
import { disableCloudPosting, enableCloudPosting } from "@/lib/nexus/reels/cloud";
import { errorMessage } from "@/lib/error-message";

export const runtime = "nodejs";

const Body = z.object({
  autoApprove: z.boolean().optional(),
  captionFooter: z.string().max(300).optional(),
  cloudPosting: z.boolean().optional(),
});

async function view(workspaceId: string) {
  const { autoApprove, captionFooter } = await getReelSettings(workspaceId);
  const row = await prisma.reelSettings.findUnique({ where: { workspaceId } });
  return { autoApprove, captionFooter, cloudPosting: row?.cloudPosting ?? false };
}

export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

/**
 * Automatic posting (owners and admins; approvals are recorded as the user who switched it on),
 * the caption line, and cloud posting (hands the Instagram token to the NEXUS cloud, or deletes it there).
 */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));

    if (body.cloudPosting === true) {
      try {
        await enableCloudPosting(workspaceId, user.id);
      } catch (err) {
        return json({ error: errorMessage(err, "Cloud posting could not be switched on.") }, 400);
      }
    } else if (body.cloudPosting === false) {
      try {
        await disableCloudPosting(workspaceId);
      } catch (err) {
        return json({ error: errorMessage(err, "Cloud posting could not be switched off. Try again.") }, 400);
      }
    }

    if (body.autoApprove !== undefined || body.captionFooter !== undefined) {
      const current = await getReelSettings(workspaceId);
      const autoApprove = body.autoApprove ?? current.autoApprove;
      const captionFooter = body.captionFooter !== undefined ? body.captionFooter.trim() : current.captionFooter;
      const autoApproveBy = autoApprove ? (body.autoApprove ? user.id : current.autoApproveBy || user.id) : null;
      await prisma.reelSettings.upsert({
        where: { workspaceId },
        create: { workspaceId, autoApprove, autoApproveBy, captionFooter },
        update: { autoApprove, autoApproveBy, captionFooter },
      });
    }
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}
