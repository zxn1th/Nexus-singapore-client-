import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess, requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { connectedInstagramAccounts } from "@/lib/nexus/reels/accounts";
import { listQueued, normaliseAccount } from "@/lib/nexus/reels/library";
import { validTime } from "@/lib/nexus/reels/scheduler";

export const runtime = "nodejs";

const MAX_SLOTS = 20;
const SlotSchema = z.object({
  account: z.string(),
  time: z.string().refine(validTime, "Time must be HH:mm"),
  trial: z.boolean().default(false),
});

export async function GET(_request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const slots = await prisma.postingSlot.findMany({ where: { workspaceId }, orderBy: [{ account: "asc" }, { time: "asc" }] });
    const accounts = await connectedInstagramAccounts(workspaceId);
    const queues = await Promise.all(
      accounts.flatMap((account) =>
        [false, true].map(async (trial) => ({ account, trial, queued: (await listQueued(account, trial)).length }))
      )
    );
    const [libraryTotal, libraryHeld] = await Promise.all([
      prisma.reelLibraryItem.count({ where: { workspaceId } }),
      prisma.reelLibraryItem.count({ where: { workspaceId, onHold: true } }),
    ]);
    return json({ slots, accounts, queues, library: { total: libraryTotal, held: libraryHeld }, timeZone: "Asia/Singapore" });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = SlotSchema.parse(await readJson(request));
    const account = normaliseAccount(body.account);
    if (!(await connectedInstagramAccounts(workspaceId)).includes(account)) {
      return json({ error: `@${account} is not connected.` }, 400);
    }
    if ((await prisma.postingSlot.count({ where: { workspaceId } })) >= MAX_SLOTS) {
      return json({ error: `Up to ${MAX_SLOTS} daily slots.` }, 400);
    }
    if (await prisma.postingSlot.findFirst({ where: { workspaceId, account, time: body.time, trial: body.trial } })) {
      return json({ error: `@${account} already has a ${body.trial ? "trial " : ""}slot at ${body.time}.` }, 400);
    }
    const slot = await prisma.postingSlot.create({ data: { workspaceId, account, time: body.time, trial: body.trial } });
    return json({ slot });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const id = new URL(request.url).searchParams.get("id") || "";
    await prisma.postingSlot.deleteMany({ where: { id, workspaceId } });
    // Reels already approved for this time are skipped too (the cloud cancels them on its next sync),
    // otherwise they would still post at a time the user removed.
    const approved = await prisma.scheduledPost.findMany({
      where: { slotId: id, workspaceId, status: "APPROVED", pendingActionId: { not: null } },
      select: { pendingActionId: true },
    });
    const actionIds = approved.map((p) => p.pendingActionId as string);
    if (actionIds.length > 0) {
      await prisma.pendingAction.updateMany({ where: { id: { in: actionIds }, status: "APPROVED" }, data: { status: "REJECTED" } });
    }
    await prisma.scheduledPost.updateMany({
      where: { slotId: id, workspaceId, status: { in: ["PLANNED", "APPROVED", "NO_VIDEO"] } },
      data: { status: "SKIPPED" },
    });
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
