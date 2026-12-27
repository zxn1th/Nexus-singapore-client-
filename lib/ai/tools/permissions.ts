import { isExecutionLabEnabled } from "../../nexus/execution-lab/feature-gate";
import type { NexusToolContext, ToolPermission } from "./types";

/**
 * Which tool permissions (NexusTool.requiredPermissions) a tool call may use.
 * Reading is always allowed; writing memory, external services and financial tools needs a
 * signed-in user and a workspace; writing local files needs the Execution Lab switched on;
 * DESTRUCTIVE is never granted by default, only when a caller passes it explicitly.
 */
export function defaultGrantedPermissions(context: NexusToolContext): ToolPermission[] {
  const granted: ToolPermission[] = ["READ_LOCAL", "READ_MEMORY", "READ_EXTERNAL"];
  const signedIn = Boolean(context.userId && context.userId !== "anonymous" && context.workspaceId);
  if (signedIn) granted.push("WRITE_MEMORY", "WRITE_EXTERNAL", "FINANCIAL");
  if (isExecutionLabEnabled()) granted.push("WRITE_LOCAL");
  return granted;
}

/** The required permissions that are not granted (empty when the call may run). */
export function missingPermissions(required: readonly ToolPermission[] | undefined, granted: readonly ToolPermission[]): ToolPermission[] {
  const allowed = new Set(granted);
  return (required || []).filter((p) => !allowed.has(p));
}
