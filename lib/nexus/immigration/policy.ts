import { createHash } from "node:crypto";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../prisma";
import { evaluateSubscription } from "../../auth/subscription";
import { requireWorkspaceAccess } from "../../workspaces/authorization";
import type { Assignment } from "./types";

export type Tx = Prisma.TransactionClient;
export class CaseError extends Error {
  constructor(
    message = "Case unavailable.",
    public status = 404,
  ) {
    super(message);
  }
}
export function ensure(
  value: unknown,
  message?: string,
  status?: number,
): asserts value {
  if (!value) throw new CaseError(message, status);
}
export const hash = (data: string | Buffer) =>
  createHash("sha256").update(data).digest("hex");
export const pilotOn = () => process.env.NEXUS_IMMIGRATION === "on";
export const localMode = () => process.env.NEXUS_CASE_REMOTE !== "on";
export const fixtureMode = () =>
  localMode() && process.env.NEXUS_CASE_SCANNER === "fixture";
export function caseOrigin() {
  const value = process.env.NEXUS_CASE_ORIGIN;
  ensure(value, "Set a trusted case origin.", 503);
  const url = new URL(value);
  ensure(
    url.origin === value &&
      (localMode()
        ? url.protocol === "http:" &&
          ["127.0.0.1", "localhost"].includes(url.hostname)
        : url.protocol === "https:" && process.env.NEXUS_DESKTOP !== "1"),
    "The configured intake origin is unavailable.",
    503,
  );
  return value;
}
export function caseRoot() {
  const root = process.env.NEXUS_CASE_ROOT;
  ensure(
    root &&
      path.isAbsolute(root) &&
      path.relative(process.cwd(), root).startsWith(".." + path.sep),
    "Set a private case directory outside the application.",
    503,
  );
  return root;
}
export function storageMode() {
  const mode = process.env.NEXUS_CASE_STORAGE ?? "local";
  ensure(
    ["drive", "local"].includes(mode),
    "Invalid case storage configuration.",
    503,
  );
  return mode;
}
export const isAdmin = (role: string) => ["OWNER", "ADMIN"].includes(role);
export const canPrepare = (role: string) =>
  role === "BOTH" || role === "PREPARER";
export const canReview = (role: string) =>
  role === "BOTH" || role === "REVIEWER";
export type Actor = {
  workspaceId: string;
  userId: string;
  admin: boolean;
  name: string;
  workspaceName: string;
  enabled: boolean;
};
export type Scope = { workspaceId: string; caseId: string };

export async function workspaceActor(
  userId: string,
  workspaceId: string,
  allowSetup = false,
): Promise<Actor> {
  ensure(pilotOn());
  const { member, workspace } = await requireWorkspaceAccess(
    userId,
    workspaceId,
  );
  ensure(workspace.type === "BUSINESS" && workspace.status === "ACTIVE");
  const [setting, user] = await Promise.all([
    prisma.immigrationSettings.findUnique({ where: { workspaceId } }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true, username: true, accountStatus: true },
    }),
  ]);
  const admin = isAdmin(member.role);
  ensure(
    user?.accountStatus === "ACTIVE" &&
      (setting?.enabled || (allowSetup && admin)),
  );
  return {
    workspaceId,
    userId,
    admin,
    name: user.displayName || user.username || "Consultant",
    workspaceName: workspace.name,
    enabled: !!setting?.enabled,
  };
}

// Recheck membership, plan and feature inside mutations and asynchronous operations.
export async function memberAccess(
  db: Tx,
  workspaceId: string,
  userId: string,
  allowSetup = false,
) {
  ensure(pilotOn());
  const member = await db.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { user: true, workspace: { include: { immigration: true } } },
  });
  ensure(
    member?.status === "ACTIVE" &&
      member.workspace.type === "BUSINESS" &&
      member.workspace.status === "ACTIVE" &&
      member.user.accountStatus === "ACTIVE" &&
      evaluateSubscription(member.user).isAllowed &&
      (member.workspace.immigration?.enabled ||
        (allowSetup && isAdmin(member.role))),
  );
  return member;
}
export async function caseAccess(db: Tx, scope: Scope, userId: string) {
  const member = await memberAccess(db, scope.workspaceId, userId);
  const assignment = await db.caseAssignment.findUnique({
    where: { workspaceId_caseId_userId: { ...scope, userId } },
  });
  ensure(assignment);
  const role = assignment.role as Assignment;
  return {
    role,
    admin: isAdmin(member.role),
    prepare: canPrepare(role),
    review: canReview(role),
  };
}
export function recordEvent(
  db: Tx,
  scope: Scope,
  actorId: string,
  message: string,
) {
  return db.caseEvent.create({ data: { ...scope, actorId, message } });
}
export const stale = "This case changed. Refresh before trying again.";
export async function changeContent(db: Tx, scope: Scope, revision: number) {
  const changed = await db.immigrationCase.updateMany({
    where: { id: scope.caseId, workspaceId: scope.workspaceId, revision },
    data: { revision: { increment: 1 } },
  });
  ensure(changed.count === 1, stale, 409);
  await cancelPending(db, scope);
}
// A signed failure after provider acceptance has no reusable link. Keep it as
// terminal history, even if another upload later changes this case.
export const pendingReminder = {
  OR: [
    { status: { in: ["DRAFT", "APPROVED"] } },
    { status: "FAILED", providerId: null, sealedLink: { not: null } },
  ],
} satisfies Prisma.CaseReminderWhereInput;
export async function cancelPending(db: Tx, scope: Scope, grantId?: string) {
  const { count } = await db.caseReminder.updateMany({
    where: {
      ...scope,
      grantId,
      ...pendingReminder,
    },
    data: { status: "CANCELLED", sealedLink: null, error: null },
  });
  if (count)
    await recordEvent(
      db,
      scope,
      "system",
      "Outstanding reminder cancelled after a change.",
    );
}
export async function enabledWorkspaces(userId: string) {
  if (!pilotOn()) return [];
  const rows = await prisma.immigrationSettings.findMany({
    where: {
      enabled: true,
      workspace: {
        type: "BUSINESS",
        status: "ACTIVE",
        members: {
          some: { userId, status: "ACTIVE", user: { accountStatus: "ACTIVE" } },
        },
      },
    },
    select: { workspaceId: true },
  });
  return rows.map((r) => r.workspaceId);
}
