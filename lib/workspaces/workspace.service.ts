import { retryInitialization, initializationTimeouts } from "./initialization";
import crypto from "node:crypto";
import { cache } from "react";
import { db } from "../auth/db";
import type { Prisma, Workspace, WorkspaceMemberRole, WorkspaceSettings } from "@prisma/client";
import { generateSlug } from "./slug";
import { requireWorkspaceAccess, requireWorkspaceRole, WorkspaceAccessError } from "./authorization";
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  updateWorkspaceSettingsSchema,
} from "./validation";
import type {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceSettingsInput,
  WorkspaceMemberViewModel,
  WorkspaceViewModel,
} from "./types";

type WorkspaceWithSettings = Workspace & { settings: WorkspaceSettings | null };

export function serializeWorkspace(
  workspace: WorkspaceWithSettings,
  role: WorkspaceMemberRole
): WorkspaceViewModel {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    type: workspace.type,
    status: workspace.status,
    role,
    region: workspace.region,
    timezone: workspace.timezone,
    currency: workspace.currency,
    locale: workspace.locale,
    description: workspace.description,
    icon: workspace.icon,
    logoUrl: workspace.logoUrl,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
    archivedAt: workspace.archivedAt ? workspace.archivedAt.toISOString() : null,
    settings: workspace.settings
      ? {
          id: workspace.settings.id,
          workspaceId: workspace.settings.workspaceId,
          locale: workspace.settings.locale,
          region: workspace.settings.region,
          timezone: workspace.settings.timezone,
          currency: workspace.settings.currency,
          weekStartsOn: workspace.settings.weekStartsOn,
          dateFormat: workspace.settings.dateFormat,
          timeFormat: workspace.settings.timeFormat,
          defaultApprovalMode: workspace.settings.defaultApprovalMode,
          createdAt: workspace.settings.createdAt.toISOString(),
          updatedAt: workspace.settings.updatedAt.toISOString(),
        }
      : null,
  };
}

/**
 * Ensures the authenticated user has exactly one primary Personal workspace.
 * Uses atomic transaction to guarantee no duplicate personal workspaces.
 */
export async function ensurePersonalWorkspace(userId: string): Promise<WorkspaceViewModel> {
  return retryInitialization(() => initializePersonalWorkspace(userId));
}

async function initializePersonalWorkspace(userId: string): Promise<WorkspaceViewModel> {
  const findPersonal = (client: Prisma.TransactionClient) => client.workspace.findFirst({
    where: { ownerId: userId, type: "PERSONAL" },
    include: { settings: true, members: { where: { userId } } },
  });
  const existing = await findPersonal(db);

  if (existing) {
    const role = existing.members[0]?.role ?? "OWNER";
    return serializeWorkspace(existing, role);
  }

  // Atomically create Personal workspace + settings + OWNER membership
  const created = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    // Re-check inside transaction to eliminate race conditions
    const check = await findPersonal(tx);

    if (check) {
      return check;
    }

    const ws = await tx.workspace.create({
      data: {
        name: "Personal Workspace",
        slug: "personal",
        type: "PERSONAL",
        status: "ACTIVE",
        ownerId: userId,
        region: "SG",
        timezone: "Asia/Singapore",
        currency: "SGD",
        locale: "en-SG",
        description: "Life, thoughtfully coordinated.",
        settings: {
          create: {
            locale: "en-SG",
            region: "SG",
            timezone: "Asia/Singapore",
            currency: "SGD",
            weekStartsOn: 1,
            dateFormat: "DD MMM YYYY",
            timeFormat: "24h",
          },
        },
        members: {
          create: {
            userId,
            role: "OWNER",
            status: "ACTIVE",
          },
        },
      },
      include: {
        settings: true,
        members: {
          where: { userId },
        },
      },
    });

    return ws;
  }, initializationTimeouts);

  const memberRole = created.members[0]?.role ?? "OWNER";
  return serializeWorkspace(created, memberRole);
}

/**
 * Creates a new Business workspace with Singapore-first defaults atomically.
 */
export async function createBusinessWorkspace(
  userId: string,
  rawInput: CreateWorkspaceInput
): Promise<WorkspaceViewModel> {
  const input = createWorkspaceSchema.parse(rawInput);
  const baseSlug = generateSlug(input.name);

  // Check slug uniqueness across user's active workspaces, append short hash if collision
  const existingSlug = await db.workspace.findFirst({
    where: {
      ownerId: userId,
      slug: baseSlug,
    },
  });

  const slug = existingSlug ? `${baseSlug}-${crypto.randomBytes(3).toString("hex")}` : baseSlug;

  const created = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const ws = await tx.workspace.create({
      data: {
        name: input.name,
        slug,
        type: "BUSINESS",
        status: "ACTIVE",
        ownerId: userId,
        description: input.description || null,
        region: input.region,
        timezone: input.timezone,
        currency: input.currency,
        locale: input.locale,
        icon: input.icon || null,
        settings: {
          create: {
            locale: input.locale,
            region: input.region,
            timezone: input.timezone,
            currency: input.currency,
            weekStartsOn: 1,
            dateFormat: "DD MMM YYYY",
            timeFormat: "24h",
          },
        },
        members: {
          create: {
            userId,
            role: "OWNER",
            status: "ACTIVE",
          },
        },
      },
      include: {
        settings: true,
        members: {
          where: { userId },
        },
      },
    });

    return ws;
  });

  const memberRole = created.members[0]?.role ?? "OWNER";
  return serializeWorkspace(created, memberRole);
}

/**
 * Retrieves all workspaces accessible to the authenticated user.
 * Personal workspace is prioritized first, followed by active business workspaces.
 */
export async function getUserWorkspaces(userId: string): Promise<WorkspaceViewModel[]> {
  // Ensure personal workspace exists
  await ensurePersonalWorkspace(userId);

  const memberships = await db.workspaceMember.findMany({
    where: {
      userId,
      status: "ACTIVE",
      workspace: {
        status: {
          in: ["ACTIVE", "ARCHIVED"],
        },
      },
    },
    include: {
      workspace: {
        include: {
          settings: true,
        },
      },
    },
    orderBy: {
      workspace: {
        createdAt: "asc",
      },
    },
  });

  const viewModels = memberships.map(m => serializeWorkspace(m.workspace, m.role));

  // Sort: PERSONAL first, then active BUSINESS workspaces, then archived
  return viewModels.sort((a, b) => {
    if (a.type === "PERSONAL") return -1;
    if (b.type === "PERSONAL") return 1;
    if (a.status === "ACTIVE" && b.status === "ARCHIVED") return -1;
    if (a.status === "ARCHIVED" && b.status === "ACTIVE") return 1;
    return a.name.localeCompare(b.name);
  });
}

export const getUserWorkspacesForRender = cache(getUserWorkspaces);

/**
 * Retrieves a single workspace by ID with membership verification.
 */
export async function getWorkspaceById(
  userId: string,
  workspaceId: string
): Promise<WorkspaceViewModel> {
  const { member, workspace } = await requireWorkspaceAccess(userId, workspaceId, { allowArchived: true });
  return serializeWorkspace(workspace, member.role);
}

/**
 * Updates workspace properties (e.g. rename, description, regional settings).
 * Requires OWNER or ADMIN role.
 */
export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  rawInput: UpdateWorkspaceInput
): Promise<WorkspaceViewModel> {
  const { member } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  const input = updateWorkspaceSchema.parse(rawInput);

  const updated = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const ws = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.region !== undefined ? { region: input.region } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        settings: {
          upsert: {
            create: {
              region: input.region ?? "SG",
              timezone: input.timezone ?? "Asia/Singapore",
              currency: input.currency ?? "SGD",
              locale: input.locale ?? "en-SG",
            },
            update: {
              ...(input.region !== undefined ? { region: input.region } : {}),
              ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
              ...(input.currency !== undefined ? { currency: input.currency } : {}),
              ...(input.locale !== undefined ? { locale: input.locale } : {}),
            },
          },
        },
      },
      include: {
        settings: true,
      },
    });

    return ws;
  });

  return serializeWorkspace(updated, member.role);
}

/**
 * Updates workspace operational settings.
 * Requires OWNER or ADMIN role.
 */
export async function updateWorkspaceSettings(
  userId: string,
  workspaceId: string,
  rawInput: UpdateWorkspaceSettingsInput
): Promise<WorkspaceViewModel> {
  const { member } = await requireWorkspaceRole(userId, workspaceId, ["OWNER", "ADMIN"]);
  const input = updateWorkspaceSettingsSchema.parse(rawInput);

  const updated = await db.$transaction(async (tx: Prisma.TransactionClient) => {
    const ws = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(input.region !== undefined ? { region: input.region } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        ...(input.locale !== undefined ? { locale: input.locale } : {}),
        settings: {
          upsert: {
            create: {
              locale: input.locale ?? "en-SG",
              region: input.region ?? "SG",
              timezone: input.timezone ?? "Asia/Singapore",
              currency: input.currency ?? "SGD",
              weekStartsOn: input.weekStartsOn ?? 1,
              dateFormat: input.dateFormat ?? "DD MMM YYYY",
              timeFormat: input.timeFormat ?? "24h",
              defaultApprovalMode: input.defaultApprovalMode ?? "STANDARD",
            },
            update: {
              ...(input.locale !== undefined ? { locale: input.locale } : {}),
              ...(input.region !== undefined ? { region: input.region } : {}),
              ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
              ...(input.currency !== undefined ? { currency: input.currency } : {}),
              ...(input.weekStartsOn !== undefined ? { weekStartsOn: input.weekStartsOn } : {}),
              ...(input.dateFormat !== undefined ? { dateFormat: input.dateFormat } : {}),
              ...(input.timeFormat !== undefined ? { timeFormat: input.timeFormat } : {}),
              ...(input.defaultApprovalMode !== undefined
                ? { defaultApprovalMode: input.defaultApprovalMode }
                : {}),
            },
          },
        },
      },
      include: {
        settings: true,
      },
    });

    return ws;
  });

  return serializeWorkspace(updated, member.role);
}

/**
 * Safely archives a business workspace.
 * Requires OWNER role. Personal workspaces CANNOT be archived.
 */
export async function archiveWorkspace(
  userId: string,
  workspaceId: string
): Promise<WorkspaceViewModel> {
  const { member, workspace } = await requireWorkspaceRole(userId, workspaceId, ["OWNER"]);

  if (workspace.type === "PERSONAL") {
    throw new WorkspaceAccessError(
      400,
      "Your Personal workspace is permanent and cannot be archived.",
      "CANNOT_ARCHIVE_PERSONAL"
    );
  }

  const updated = await db.workspace.update({
    where: { id: workspaceId },
    data: {
      status: "ARCHIVED",
      archivedAt: new Date(),
    },
    include: {
      settings: true,
    },
  });

  return serializeWorkspace(updated, member.role);
}

/**
 * Restores an archived workspace back to ACTIVE.
 * Requires OWNER role.
 */
export async function restoreWorkspace(
  userId: string,
  workspaceId: string
): Promise<WorkspaceViewModel> {
  const { member } = await requireWorkspaceRole(userId, workspaceId, ["OWNER"], { allowArchived: true });

  const updated = await db.workspace.update({
    where: { id: workspaceId },
    data: {
      status: "ACTIVE",
      archivedAt: null,
    },
    include: {
      settings: true,
    },
  });

  return serializeWorkspace(updated, member.role);
}

/**
 * Returns the list of active members in a workspace.
 * Verifies requesting user is an active member.
 */
export async function getWorkspaceMembers(
  userId: string,
  workspaceId: string
): Promise<WorkspaceMemberViewModel[]> {
  await requireWorkspaceAccess(userId, workspaceId);

  const members = await db.workspaceMember.findMany({
    where: {
      workspaceId,
      status: "ACTIVE",
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          displayName: true,
          firstName: true,
          lastName: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: {
      joinedAt: "asc",
    },
  });

  return members.map(m => ({
    id: m.id,
    workspaceId: m.workspaceId,
    userId: m.userId,
    role: m.role,
    status: m.status,
    joinedAt: m.joinedAt.toISOString(),
    user: m.user,
  }));
}

/**
 * Returns owner-level summary of all accessible workspaces.
 */
export async function getOwnerWorkspaceOverview(userId: string) {
  const workspaces = await getUserWorkspaces(userId);
  const activeCount = workspaces.filter(w => w.status === "ACTIVE").length;
  const businessCount = workspaces.filter(
    w => w.type === "BUSINESS" && w.status === "ACTIVE"
  ).length;

  return {
    totalWorkspaces: workspaces.length,
    activeWorkspaces: activeCount,
    businessWorkspaces: businessCount,
    workspaces,
  };
}
