import { defaultGrantedPermissions, missingPermissions } from "@/lib/ai/tools/permissions";
import { toolRegistry } from "@/lib/ai/tools/registry";
import type { NexusToolContext } from "@/lib/ai/tools/types";
import type { NexusToolResult } from "@/lib/ai/types";

/** Saved deployment settings can narrow a run's access, never add privileges. */
export function resolveRunPolicy(
  context: NexusToolContext,
  requestedTools: string[],
  settings: Record<string, unknown> | undefined,
  defaultTemperature = 0.2,
) {
  const draftOnly = settings?.autonomousBoundary === "draft_only";
  const memoryEnabled = settings?.enableMemoryMesh !== false;
  const grantedPermissions = defaultGrantedPermissions(context).filter((permission) => {
    if (!memoryEnabled && (permission === "READ_MEMORY" || permission === "WRITE_MEMORY")) return false;
    // FINANCIAL covers writes as well as reads, so it cannot be granted to a draft-only run.
    return !draftOnly || permission.startsWith("READ_");
  });
  const toolKeys = toolRegistry.listAvailable(context, requestedTools)
    .filter((tool) => missingPermissions(tool.requiredPermissions, grantedPermissions).length === 0)
    .map((tool) => tool.key);
  const temperature = settings?.temperature;
  return {
    grantedPermissions,
    toolKeys,
    temperature: typeof temperature === "number" && temperature >= 0 && temperature <= 1
      ? temperature : defaultTemperature,
    instructions: [
      draftOnly && "Draft only. Do not make changes, place orders, send messages or claim an action was taken.",
      !memoryEnabled && "Memory and Second Brain access are off. Do not retrieve or store memories or documents.",
    ].filter(Boolean).join("\n"),
  };
}

/** Use the recorded tool outcome even if the model claims the operation succeeded. */
export function incompleteToolResult(results: NexusToolResult[]) {
  if (results.some(({ data, success }) => success && data && typeof data === "object"
    && "status" in data && data.status === "APPROVAL_REQUIRED")) {
    return {
      status: "REQUIRES_APPROVAL" as const,
      summary: "An action is waiting for approval",
      content: "Review the pending action in Approvals. It has not been executed.",
    };
  }
  if (results.length > 0 && !results.some((result) => result.success)) {
    return {
      status: "FAILED" as const,
      summary: "No tool call succeeded",
      content: "The requested tools could not complete this task. Check the inputs, connection and permissions before retrying.",
    };
  }
}
