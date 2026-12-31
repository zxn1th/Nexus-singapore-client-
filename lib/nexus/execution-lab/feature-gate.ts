/**
 * Execution Lab Feature Gate
 * 
 * Centralised kill-switch for the Execution Lab sandbox.
 * When disabled (default), all lab API routes return 501,
 * all lab tools are excluded from agent tool lists,
 * and the tool registry skips registration.
 *
 * To re-enable, set EXECUTION_LAB_ENABLED=true in .env
 * AFTER proper containerised isolation is implemented.
 */

export function isExecutionLabEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const flag = process.env.EXECUTION_LAB_ENABLED;
  return flag === "true" || flag === "1";
}

/**
 * Execution Lab tool keys that must be gated behind the feature flag.
 */
export const EXECUTION_LAB_TOOL_KEYS = new Set([
  "workspace_create",
  "workspace_list_files",
  "workspace_read_file",
  "workspace_write_file",
  "terminal_run",
  "terminal_get_status",
  "terminal_cancel",
  "browser_open",
  "browser_inspect",
  "browser_interact",
  "browser_screenshot",
  "workspace_export",
]);
