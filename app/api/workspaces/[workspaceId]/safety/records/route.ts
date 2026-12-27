import { z } from "zod";
import { apiUser, assertOrigin, failure, json, readJson } from "@/lib/auth/http";
import { requireWorkspaceAccess } from "@/lib/workspaces/authorization";
import { createSafetyRecord, listSafetyRecords, withFlag } from "@/lib/nexus/safety/registers";
import { SAFETY_KINDS, isSafetyKind } from "@/lib/nexus/safety/types";

export const runtime = "nodejs";

const Body = z.object({ kind: z.enum(SAFETY_KINDS), data: z.record(z.string(), z.any()) });

/** The records of one register (or all), newest first. */
export async function GET(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const kind = new URL(request.url).searchParams.get("kind");
    const records = await listSafetyRecords(workspaceId, isSafetyKind(kind) ? kind : undefined, 500);
    const now = new Date();
    return json({ records: records.map((r) => withFlag(r, now)) });
  } catch (error) {
    return failure(error);
  }
}

/** Adds a record to a register. Any member of the workspace. */
export async function POST(request: Request, props: { params: Promise<{ workspaceId: string }> }) {
  try {
    assertOrigin(request);
    const user = await apiUser();
    const { workspaceId } = await props.params;
    await requireWorkspaceAccess(user.id, workspaceId);
    const { kind, data } = Body.parse(await readJson(request));
    return json({ record: withFlag(await createSafetyRecord(workspaceId, user.id, kind, data)) }, 201);
  } catch (error) {
    return failure(error);
  }
}
