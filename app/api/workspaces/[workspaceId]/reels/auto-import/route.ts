import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { AuthFailure } from "@/lib/auth/types";
import { prisma } from "@/lib/prisma";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { isNexusOwner, ownerIdsFrom } from "@/lib/nexus/product-finder/rules";
import { autoImportEnabled, ownerReelsWorkspace, runAutoImport, sourceRoot } from "@/lib/nexus/reels/auto-import";

export const runtime = "nodejs";

type Props = { params: Promise<{ workspaceId: string }> };

/** Reel auto-import is the NEXUS Owner's only. Everyone else gets "not found". */
async function requireOwner(workspaceId: string) {
  const user = await apiUser();
  if (!isNexusOwner(user, ownerIdsFrom(process.env.NEXUS_OWNER_IDS))) throw new AuthFailure(404, "Not found.");
  await requireWorkspaceAccess(user.id, workspaceId);
  return user;
}

async function view(workspaceId: string) {
  const [target, settings, recent, enabled] = await Promise.all([
    ownerReelsWorkspace(),
    prisma.reelAutoImportSettings.findUnique({ where: { workspaceId } }),
    prisma.reelAutoImport.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" }, take: 20, select: { title: true, status: true, reason: true, updatedAt: true } }),
    autoImportEnabled(workspaceId),
  ]);
  return {
    enabled,
    isTarget: target?.workspaceId === workspaceId,
    folder: sourceRoot(),
    lastScanAt: settings?.lastScanAt?.toISOString() ?? null,
    lastScanSummary: settings?.lastScanSummary ?? null,
    cleanupEnabled: Boolean(settings?.cleanupEnabled),
    lastCleanupOn: settings?.lastCleanupOn ?? null,
    lastCleanupSummary: settings?.lastCleanupSummary ?? null,
    recent: recent.map((r) => ({ title: r.title, status: r.status, reason: r.reason, at: r.updatedAt.toISOString() })),
  };
}

/** Status of the auto-import for this workspace. */
export async function GET(_request: Request, props: Props) {
  try {
    const { workspaceId } = await props.params;
    await requireOwner(workspaceId);
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

const Patch = z.object({ enabled: z.boolean().optional(), cleanupEnabled: z.boolean().optional() }).refine((v) => v.enabled !== undefined || v.cleanupEnabled !== undefined);

/** The switches: auto-import, and the posted-reel clean-up (off until the Owner switches it on). */
export async function PATCH(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const { workspaceId } = await props.params;
    const user = await requireOwner(workspaceId);
    const body = Patch.parse(await readJson(request));
    const data = { ...(body.enabled !== undefined ? { enabled: body.enabled } : {}), ...(body.cleanupEnabled !== undefined ? { cleanupEnabled: body.cleanupEnabled } : {}), updatedBy: user.id };
    await prisma.reelAutoImportSettings.upsert({ where: { workspaceId }, create: { workspaceId, ...data }, update: data });
    return json(await view(workspaceId));
  } catch (error) {
    return failure(error);
  }
}

const Post = z.object({ action: z.literal("scan") });

/** "Check now": one scan straight away (local files only). */
export async function POST(request: Request, props: Props) {
  try {
    assertOrigin(request);
    const { workspaceId } = await props.params;
    await requireOwner(workspaceId);
    Post.parse(await readJson(request));
    const target = await ownerReelsWorkspace();
    const summary = await runAutoImport({ target: target?.workspaceId === workspaceId ? target : null });
    return json({ summary, ...(await view(workspaceId)) });
  } catch (error) {
    return failure(error);
  }
}
