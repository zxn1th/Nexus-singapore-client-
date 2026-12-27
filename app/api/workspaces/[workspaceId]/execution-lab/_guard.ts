import { NextResponse } from "next/server";
import { isExecutionLabEnabled } from "@/lib/nexus/execution-lab/feature-gate";

/**
 * Execution Lab API route guard.
 * Returns a 501 response if the Execution Lab is disabled.
 * Returns null if the lab is enabled (caller should proceed normally).
 *
 * Usage in any execution-lab route handler:
 *   const blocked = checkExecutionLabGate();
 *   if (blocked) return blocked;
 */
export function checkExecutionLabGate(): NextResponse | null {
  if (!isExecutionLabEnabled()) {
    return NextResponse.json(
      {
        error: "Execution Lab is disabled for security hardening.",
        code: "EXECUTION_LAB_DISABLED",
        message:
          "The Execution Lab sandbox is disabled because it runs on the bare host OS without container isolation. " +
          "Set EXECUTION_LAB_ENABLED=true in .env only after implementing proper sandboxing (Docker, namespaces, resource limits).",
      },
      { status: 501 }
    );
  }
  return null;
}
