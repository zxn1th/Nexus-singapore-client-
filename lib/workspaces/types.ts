import type { WorkspaceMemberRole, WorkspaceMemberStatus, WorkspaceStatus, WorkspaceType } from "@prisma/client";

export type { WorkspaceMemberRole, WorkspaceMemberStatus, WorkspaceStatus, WorkspaceType };

export interface WorkspaceSettingsData {
  id: string;
  workspaceId: string;
  locale: string;
  region: string;
  timezone: string;
  currency: string;
  weekStartsOn: number;
  dateFormat: string;
  timeFormat: string;
  defaultApprovalMode: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceViewModel {
  id: string;
  name: string;
  slug: string;
  type: WorkspaceType;
  status: WorkspaceStatus;
  role: WorkspaceMemberRole;
  region: string;
  timezone: string;
  currency: string;
  locale: string;
  description: string | null;
  icon: string | null;
  logoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  settings?: WorkspaceSettingsData | null;
}

export interface WorkspaceMemberViewModel {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceMemberRole;
  status: WorkspaceMemberStatus;
  joinedAt: string;
  user: {
    id: string;
    email: string;
    displayName: string | null;
    firstName: string | null;
    lastName: string | null;
    avatarUrl: string | null;
  };
}

export interface CreateWorkspaceInput {
  name: string;
  description?: string;
  region?: string;
  timezone?: string;
  currency?: string;
  locale?: string;
  icon?: string;
}

export interface UpdateWorkspaceInput {
  name?: string;
  description?: string;
  region?: string;
  timezone?: string;
  currency?: string;
  locale?: string;
  icon?: string;
}

export interface UpdateWorkspaceSettingsInput {
  locale?: string;
  region?: string;
  timezone?: string;
  currency?: string;
  weekStartsOn?: number;
  dateFormat?: string;
  timeFormat?: string;
  defaultApprovalMode?: string;
}

export type NexusContext =
  | { type: "GLOBAL" }
  | { type: "WORKSPACE"; workspaceId: string };
