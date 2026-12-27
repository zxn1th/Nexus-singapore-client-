import { db } from "../auth/db";
import type { WorkspaceMemberRole } from "@prisma/client";
import { requireActiveSubscription } from "../auth/subscription";

export class WorkspaceAccessError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = "FORBIDDEN"
  ) {
    super(message);
    this.name = "WorkspaceAccessError";
  }
}

export async function getWorkspaceMembership(userId: string, workspaceId: string) {
  return db.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
    include: {
      workspace: {
        include: {
          settings: true,
        },
      },
    },
  });
}

export async function requireWorkspaceAccess(userId: string, workspaceId: string) {
  if (!workspaceId) {
    throw new WorkspaceAccessError(400, "Workspace ID is required.", "INVALID_INPUT");
  }

  // Hard gate: subscription must be active and valid
  await requireActiveSubscription(userId);

  const membership = await getWorkspaceMembership(userId, workspaceId);

  if (!membership || membership.status !== "ACTIVE") {
    throw new WorkspaceAccessError(
      403,
      "You do not have access to this workspace.",
      "ACCESS_DENIED"
    );
  }

  if (membership.workspace.status === "SUSPENDED") {
    throw new WorkspaceAccessError(
      403,
      "This workspace is currently suspended.",
      "WORKSPACE_SUSPENDED"
    );
  }

  return {
    member: membership,
    workspace: membership.workspace,
    settings: membership.workspace.settings,
  };
}

export async function requireWorkspaceRole(
  userId: string,
  workspaceId: string,
  allowedRoles: WorkspaceMemberRole[]
) {
  const context = await requireWorkspaceAccess(userId, workspaceId);

  if (!allowedRoles.includes(context.member.role)) {
    throw new WorkspaceAccessError(
      403,
      "You do not have permission to perform this operation.",
      "INSUFFICIENT_PERMISSIONS"
    );
  }

  return context;
}
