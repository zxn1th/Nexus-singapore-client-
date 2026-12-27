import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceRole } from "@/lib/workspaces/authorization";
import { prisma } from "@/lib/prisma";
import { connectedInstagramAccounts } from "@/lib/nexus/reels/accounts";
import { normaliseAccount } from "@/lib/nexus/reels/library";

export const runtime = "nodejs";

/**
 * The recommended daily plan (Singapore time): the main account posts three new
 * videos; the second account posts the same three later the same day, the first
 * two as trial reels and the third as a normal reel.
 */
const RECOMMENDED_PLAN = {
  main: [{ time: "08:00", trial: false }, { time: "12:30", trial: false }, { time: "19:30", trial: false }],
  second: [{ time: "10:00", trial: true }, { time: "15:00", trial: true }, { time: "21:00", trial: false }],
};

const Body = z.object({ main: z.string(), second: z.string().optional() });

/** Replaces all posting times with the recommended plan. Reels already approved are kept. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceRole(user.id, workspaceId, ["OWNER", "ADMIN"]);
    const body = Body.parse(await readJson(request));
    const main = normaliseAccount(body.main);
    const second = body.second ? normaliseAccount(body.second) : null;
    const connected = await connectedInstagramAccounts(workspaceId);
    for (const account of [main, second].filter(Boolean) as string[]) {
      if (!connected.includes(account)) return json({ error: `@${account} is not connected.` }, 400);
    }
    if (second === main) return json({ error: "Choose two different accounts." }, 400);

    const old = await prisma.postingSlot.findMany({ where: { workspaceId }, select: { id: true } });
    await prisma.scheduledPost.updateMany({
      where: { workspaceId, slotId: { in: old.map((s) => s.id) }, status: { in: ["PLANNED", "NO_VIDEO"] } },
      data: { status: "SKIPPED" },
    });
    await prisma.postingSlot.deleteMany({ where: { workspaceId } });
    const rows = [
      ...RECOMMENDED_PLAN.main.map((s) => ({ workspaceId, account: main, ...s })),
      ...(second ? RECOMMENDED_PLAN.second.map((s) => ({ workspaceId, account: second, ...s })) : []),
    ];
    for (const row of rows) await prisma.postingSlot.create({ data: row });
    return json({ slots: rows.length });
  } catch (error) {
    return failure(error);
  }
}
