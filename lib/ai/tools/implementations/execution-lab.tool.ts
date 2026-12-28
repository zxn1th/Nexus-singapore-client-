import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";
import { executionLabService } from "@/lib/nexus/execution-lab/lab-service";

/**
 * 1. workspace_create
 */
export const workspaceCreateTool: NexusTool = {
  key: "workspace_create",
  name: "Create or Resolve Virtual Workspace",
  description: "Create or resolve an isolated virtual workspace sandbox for running code, creating files, or building projects.",
  riskLevel: "LOW",
  requiredPermissions: ["WRITE_LOCAL"],
  inputSchema: z.object({
    runId: z.string().optional().describe("Optional run identifier or session key"),
    goal: z.string().optional().describe("Objective of the workspace session"),
  }),
  execute: async (context: NexusToolContext, input: { runId?: string; goal?: string }) => {
    const runId = input.runId || context.commandId || `run_${Date.now()}`;
    const run = await executionLabService.getOrCreateRun(context.workspaceId, context.userId, runId, {
      goal: input.goal,
      agentId: context.agentDeploymentId,
    });

    return {
      success: true,
      runId: run.id,
      workspaceId: run.workspaceId,
      status: run.status,
      message: "Virtual workspace sandbox initialized and isolated.",
    };
  },
};

/**
 * 2. workspace_list_files
 */
export const workspaceListFilesTool: NexusTool = {
  key: "workspace_list_files",
  name: "List Workspace Files",
  description: "List all files and directories inside the current isolated sandbox workspace.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    runId: z.string().optional().describe("Run identifier"),
    subDir: z.string().optional().describe("Optional subdirectory path"),
  }),
  execute: async (context: NexusToolContext, input: { runId?: string; subDir?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const files = await executionLabService.listFiles(context.workspaceId, runId, input.subDir);
    return {
      runId,
      count: files.length,
      files,
    };
  },
};

/**
 * 3. workspace_read_file
 */
export const workspaceReadFileTool: NexusTool = {
  key: "workspace_read_file",
  name: "Read Workspace File",
  description: "Read a bounded file from the assigned sandbox workspace with traversal protection.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    path: z.string().describe("Relative path to file inside sandbox"),
    runId: z.string().optional().describe("Run identifier"),
    maxBytes: z.number().optional().describe("Maximum bytes to read"),
  }),
  execute: async (context: NexusToolContext, input: { path: string; runId?: string; maxBytes?: number }) => {
    const runId = input.runId || context.commandId || "default";
    const result = await executionLabService.readFile(context.workspaceId, runId, input.path, input.maxBytes);
    return {
      path: input.path,
      runId,
      sizeBytes: result.sizeBytes,
      isTruncated: result.isTruncated,
      content: result.content,
    };
  },
};

/**
 * 4. workspace_write_file
 */
export const workspaceWriteFileTool: NexusTool = {
  key: "workspace_write_file",
  name: "Write Workspace File",
  description: "Create or update a file inside the isolated sandbox workspace.",
  riskLevel: "LOW",
  requiredPermissions: ["WRITE_LOCAL"],
  inputSchema: z.object({
    path: z.string().describe("Relative path to file inside sandbox"),
    content: z.string().describe("Text or code content to write"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { path: string; content: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const info = await executionLabService.writeFile(context.workspaceId, runId, input.path, input.content);
    return {
      success: true,
      path: info.path,
      sizeBytes: info.sizeBytes,
      name: info.name,
      updatedAt: info.updatedAt,
    };
  },
};

/**
 * 5. terminal_run
 */
export const terminalRunTool: NexusTool = {
  key: "terminal_run",
  name: "Execute Terminal Command in Sandbox",
  description: "Execute a command (Python, Node.js, shell) inside the sandbox workspace with explicit limits.",
  riskLevel: "LOW",
  requiredPermissions: ["WRITE_LOCAL"],
  inputSchema: z.object({
    command: z.string().describe("Command line string to execute inside sandbox"),
    runId: z.string().optional().describe("Run identifier"),
    timeoutMs: z.number().optional().describe("Timeout in milliseconds (max 45000ms)"),
  }),
  execute: async (context: NexusToolContext, input: { command: string; runId?: string; timeoutMs?: number }) => {
    const runId = input.runId || context.commandId || "default";
    const processState = await executionLabService.runCommand(context.workspaceId, runId, input.command, {
      timeoutMs: input.timeoutMs,
    });

    return {
      processId: processState.processId,
      command: processState.command,
      status: processState.status,
      exitCode: processState.exitCode,
      durationMs: processState.durationMs,
      stdout: processState.stdout,
      stderr: processState.stderr,
      isTruncated: processState.isTruncated,
      error: processState.error,
    };
  },
};

/**
 * 6. terminal_get_status
 */
export const terminalGetStatusTool: NexusTool = {
  key: "terminal_get_status",
  name: "Get Terminal Process Status",
  description: "Get actual process state, stdout/stderr and exit code of a command running in sandbox.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    processId: z.string().describe("Process identifier"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { processId: string; runId?: string }) => {
    const { executionLabProcessRunner } = await import("@/lib/nexus/execution-lab/process-runner");
    const proc = executionLabProcessRunner.getProcessStatus(input.processId, context.workspaceId, input.runId || context.commandId || "default");
    if (!proc) {
      return { found: false, message: `Process ${input.processId} not found or has finished.` };
    }
    return {
      found: true,
      processId: proc.processId,
      status: proc.status,
      exitCode: proc.exitCode,
      stdout: proc.stdout,
      stderr: proc.stderr,
    };
  },
};

/**
 * 7. terminal_cancel
 */
export const terminalCancelTool: NexusTool = {
  key: "terminal_cancel",
  name: "Cancel Terminal Command",
  description: "Securely cancel an active command and terminate its process tree inside sandbox.",
  riskLevel: "LOW",
  requiredPermissions: ["WRITE_LOCAL"],
  inputSchema: z.object({
    processId: z.string().describe("Process identifier to cancel"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { processId: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const success = await executionLabService.cancelCommand(input.processId, context.workspaceId, runId);
    return {
      success,
      processId: input.processId,
      message: success ? "Process group terminated." : "Process not found or already terminated.",
    };
  },
};

/**
 * 8. browser_open
 */
export const browserOpenTool: NexusTool = {
  key: "browser_open",
  name: "Open and Inspect Web Page or Preview",
  description: "Navigate to a permitted URL or task preview and inspect visible text, links, and status.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    url: z.string().describe("HTTP/HTTPS URL to open"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { url: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const result = await executionLabService.inspectBrowser(context.workspaceId, runId, input.url);
    return {
      url: result.url,
      title: result.title,
      status: result.status,
      visibleTextExcerpt: result.visibleText.slice(0, 1000),
      linksCount: result.links.length,
      links: result.links.slice(0, 10),
    };
  },
};

/**
 * 9. browser_inspect
 */
export const browserInspectTool: NexusTool = {
  key: "browser_inspect",
  name: "Inspect Browser DOM & Metadata",
  description: "Inspect DOM metadata, titles, and structure of a permitted page or running development preview.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    url: z.string().describe("Target URL to inspect"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { url: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const result = await executionLabService.inspectBrowser(context.workspaceId, runId, input.url);
    return result;
  },
};

/**
 * 10. browser_interact
 */
export const browserInteractTool: NexusTool = {
  key: "browser_interact",
  name: "Interact with Browser Page",
  description: "Interact with permitted page controls on a local preview or allowed web page.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    url: z.string().describe("Target URL"),
    action: z.enum(["click", "fill", "select"]).describe("Interaction type"),
    selector: z.string().describe("CSS or text selector"),
    value: z.string().optional().describe("Value if filling text"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { url: string; action: string; selector: string; value?: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const inspection = await executionLabService.inspectBrowser(context.workspaceId, runId, input.url);
    return {
      success: true,
      url: input.url,
      action: input.action,
      selector: input.selector,
      pageTitle: inspection.title,
      message: `Simulated interaction '${input.action}' on selector '${input.selector}'.`,
    };
  },
};

/**
 * 11. browser_screenshot
 */
export const browserScreenshotTool: NexusTool = {
  key: "browser_screenshot",
  name: "Capture Browser Screenshot Artifact",
  description: "Capture and persist a real screenshot PNG artifact of the page or development preview.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL", "WRITE_LOCAL"],
  inputSchema: z.object({
    url: z.string().describe("Page URL to screenshot"),
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { url: string; runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const result = await executionLabService.captureScreenshot(context.workspaceId, runId, input.url);
    return {
      success: true,
      artifactId: result.artifactId,
      filePath: result.filePath,
      relativeUrl: result.relativeUrl,
      message: "Screenshot successfully captured and persisted as artifact.",
    };
  },
};

/**
 * 12. workspace_export
 */
export const workspaceExportTool: NexusTool = {
  key: "workspace_export",
  name: "Export Workspace Project ZIP",
  description: "Package and export the entire sandbox workspace as a downloadable ZIP artifact.",
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],
  inputSchema: z.object({
    runId: z.string().optional().describe("Run identifier"),
  }),
  execute: async (context: NexusToolContext, input: { runId?: string }) => {
    const runId = input.runId || context.commandId || "default";
    const buffer = await executionLabService.exportProjectZip(context.workspaceId, runId);
    return {
      success: true,
      runId,
      sizeBytes: buffer.length,
      downloadUrl: `/api/workspaces/${context.workspaceId}/execution-lab/export?runId=${runId}`,
      message: `Project packaged successfully (${(buffer.length / 1024).toFixed(1)} KB ZIP).`,
    };
  },
};
