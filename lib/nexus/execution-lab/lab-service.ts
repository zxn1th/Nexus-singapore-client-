import fs from "fs";
import path from "path";
import {
  BrowserInspectionResult,
  DevServerState,
  ExecutionLabRun,
  ExecutionLabStatus,
  SandboxProcessState,
  WorkspaceFileInfo,
} from "./types";
import { executionLabWorkspaceManager } from "./workspace-manager";
import { executionLabProcessRunner } from "./process-runner";
import { executionLabBrowserRunner } from "./browser-runner";

export class ExecutionLabService {
  private runs = new Map<string, ExecutionLabRun>();

  /**
   * Initializes or gets an active run in a workspace
   */
  async getOrCreateRun(
    workspaceId: string,
    userId: string,
    runId?: string,
    options?: { goal?: string; agentId?: string; agentName?: string }
  ): Promise<ExecutionLabRun> {
    const id = runId || `run_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const existing = this.runs.get(id);

    if (existing) {
      if (existing.workspaceId !== workspaceId) {
        throw new Error("Access Denied: Run does not belong to this workspace.");
      }
      return existing;
    }

    executionLabWorkspaceManager.ensureWorkspace(workspaceId, id);

    const newRun: ExecutionLabRun = {
      id,
      workspaceId,
      userId,
      goal: options?.goal || "Operational Task Execution",
      agentId: options?.agentId || "nexus-core",
      agentName: options?.agentName || "Specialist Agent",
      status: "RUNNING",
      processes: [],
      artifacts: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    this.runs.set(id, newRun);
    return newRun;
  }

  /**
   * Get an existing run by ID with strict workspace verification
   */
  getRun(workspaceId: string, runId: string): ExecutionLabRun | undefined {
    const run = this.runs.get(runId);
    if (!run || run.workspaceId !== workspaceId) return undefined;

    // Attach latest dev server state if running
    const devServer = executionLabProcessRunner.getDevServer(workspaceId, runId);
    if (devServer) {
      run.devServer = devServer;
    }

    return run;
  }

  /**
   * List all runs for a workspace
   */
  listRuns(workspaceId: string): ExecutionLabRun[] {
    return Array.from(this.runs.values()).filter((r) => r.workspaceId === workspaceId);
  }

  /**
   * Update run status
   */
  updateRunStatus(workspaceId: string, runId: string, status: ExecutionLabStatus): void {
    const run = this.getRun(workspaceId, runId);
    if (run) {
      run.status = status;
      run.updatedAt = new Date().toISOString();
    }
  }

  // --- Terminal & Command Operations ---

  async runCommand(
    workspaceId: string,
    runId: string,
    command: string,
    options?: { timeoutMs?: number; env?: Record<string, string> }
  ): Promise<SandboxProcessState> {
    const run = await this.getOrCreateRun(workspaceId, "system", runId);
    run.status = "RUNNING";

    const processState = await executionLabProcessRunner.runCommand(workspaceId, runId, command, options);
    run.processes.push(processState);
    run.updatedAt = new Date().toISOString();

    if (processState.status === "COMPLETED") {
      run.status = "SUCCEEDED";
    } else if (processState.status === "TIMED_OUT") {
      run.status = "TIMED_OUT";
    } else if (processState.status === "CANCELLED") {
      run.status = "CANCELLED";
    } else {
      run.status = "FAILED";
    }

    return processState;
  }

  async cancelCommand(processId: string, workspaceId: string, runId: string): Promise<boolean> {
    const run = this.getRun(workspaceId, runId);
    const success = await executionLabProcessRunner.cancelCommand(processId, workspaceId, runId);
    if (run && success) {
      run.status = "CANCELLED";
      run.updatedAt = new Date().toISOString();
    }
    return success;
  }

  // --- File Workspace Operations ---

  async listFiles(workspaceId: string, runId: string, subDir?: string): Promise<WorkspaceFileInfo[]> {
    return executionLabWorkspaceManager.listFiles(workspaceId, runId, subDir);
  }

  async readFile(
    workspaceId: string,
    runId: string,
    relativePath: string,
    maxBytes?: number
  ): Promise<{ content: string; isTruncated: boolean; sizeBytes: number }> {
    return executionLabWorkspaceManager.readFile(workspaceId, runId, relativePath, maxBytes);
  }

  async writeFile(
    workspaceId: string,
    runId: string,
    relativePath: string,
    content: string | Buffer
  ): Promise<WorkspaceFileInfo> {
    const run = await this.getOrCreateRun(workspaceId, "system", runId);
    const fileInfo = await executionLabWorkspaceManager.createOrUpdateFile(
      workspaceId,
      runId,
      relativePath,
      content
    );

    // Track as artifact if relevant
    const ext = fileInfo.extension;
    if (["html", "json", "png", "jpg", "md", "csv", "pdf", "py", "js", "ts"].includes(ext)) {
      if (!run.artifacts.some((a) => a.path === fileInfo.path)) {
        run.artifacts.push({
          id: `art_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: fileInfo.name,
          path: fileInfo.path,
          sizeBytes: fileInfo.sizeBytes,
          mimeType: ext === "html" ? "text/html" : ext === "json" ? "application/json" : "text/plain",
          createdAt: new Date().toISOString(),
        });
      }
    }

    run.updatedAt = new Date().toISOString();
    return fileInfo;
  }

  async deleteFile(workspaceId: string, runId: string, relativePath: string): Promise<boolean> {
    return executionLabWorkspaceManager.deleteFile(workspaceId, runId, relativePath);
  }

  async exportProjectZip(workspaceId: string, runId: string): Promise<Buffer> {
    return executionLabWorkspaceManager.exportZip(workspaceId, runId);
  }

  // --- Development Server & Live Preview ---

  async startDevServer(workspaceId: string, runId: string, command: string): Promise<DevServerState> {
    const run = await this.getOrCreateRun(workspaceId, "system", runId);
    const devServer = await executionLabProcessRunner.startDevServer(workspaceId, runId, command);
    run.devServer = devServer;
    run.updatedAt = new Date().toISOString();
    return devServer;
  }

  async stopDevServer(workspaceId: string, runId: string): Promise<boolean> {
    const run = this.getRun(workspaceId, runId);
    const stopped = await executionLabProcessRunner.stopDevServer(workspaceId, runId);
    if (run && run.devServer) {
      run.devServer.status = "STOPPED";
      run.updatedAt = new Date().toISOString();
    }
    return stopped !== null;
  }

  getDevServer(workspaceId: string, runId: string): DevServerState | undefined {
    return executionLabProcessRunner.getDevServer(workspaceId, runId) || undefined;
  }

  getRunState(runId: string): ExecutionLabRun | undefined {
    return this.runs.get(runId);
  }

  // --- Browser Tooling Operations ---

  async inspectBrowser(
    workspaceId: string,
    runId: string,
    targetUrl: string
  ): Promise<BrowserInspectionResult> {
    const devServer = this.getDevServer(workspaceId, runId);
    return executionLabBrowserRunner.inspect(targetUrl, {
      allowedLocalPort: devServer?.port,
    });
  }

  async captureScreenshot(
    workspaceId: string,
    runId: string,
    targetUrl: string
  ): Promise<{ artifactId: string; filePath: string; relativeUrl: string }> {
    const devServer = this.getDevServer(workspaceId, runId);
    const result = await executionLabBrowserRunner.captureScreenshot(targetUrl, workspaceId, runId, {
      allowedLocalPort: devServer?.port,
    });

    const run = this.getRun(workspaceId, runId);
    if (run) {
      run.artifacts.push({
        id: result.artifactId,
        name: path.basename(result.filePath),
        path: `artifacts/${path.basename(result.filePath)}`,
        sizeBytes: fs.existsSync(result.filePath) ? fs.statSync(result.filePath).size : 0,
        mimeType: "image/png",
        createdAt: new Date().toISOString(),
      });
      run.updatedAt = new Date().toISOString();
    }

    return result;
  }
}

export const executionLabService = new ExecutionLabService();
