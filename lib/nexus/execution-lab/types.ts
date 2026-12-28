export type ExecutionLabStatus =
  | "QUEUED"
  | "PROVISIONING"
  | "RUNNING"
  | "NEEDS_APPROVAL"
  | "SUCCEEDED"
  | "FAILED"
  | "TIMED_OUT"
  | "CANCELLED"
  | "CLEANING_UP";

export interface SandboxProcessState {
  workspaceId: string;
  runId: string;
  processId: string;
  command: string;
  status: "RUNNING" | "COMPLETED" | "SUCCEEDED" | "FAILED" | "TIMED_OUT" | "CANCELLED";
  pid?: number;
  exitCode?: number | null;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  stdout: string;
  stderr: string;
  isTruncated: boolean;
  truncated?: boolean;
  error?: string;
}

export interface WorkspaceFileInfo {
  path: string;
  name: string;
  sizeBytes: number;
  size?: number;
  isDirectory: boolean;
  extension: string;
  updatedAt: string;
}

export interface DevServerState {
  runId: string;
  workspaceId: string;
  port: number;
  command: string;
  status: "STARTING" | "HEALTHY" | "READY" | "FAILED" | "STOPPED";
  previewUrl: string;
  pid?: number;
  startedAt: string;
  lastHealthCheck?: string;
}

export interface BrowserInspectionResult {
  url: string;
  title: string;
  status: number;
  visibleText: string;
  textContent?: string;
  links: Array<{ text: string; href: string }>;
  meta: Record<string, string>;
  screenshotArtifactId?: string;
  screenshotUrl?: string;
  screenshotBase64?: string;
  timestamp: string;
}

export interface ExecutionLabRun {
  id: string;
  runId?: string;
  workspaceId: string;
  userId: string;
  agentId?: string;
  agentName?: string;
  goal?: string;
  status: ExecutionLabStatus;
  processes: SandboxProcessState[];
  devServer?: DevServerState;
  artifacts: Array<{
    id: string;
    name: string;
    path: string;
    sizeBytes: number;
    mimeType: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface SandboxSecurityLimits {
  maxExecutionTimeMs: number;
  maxOutputSizeBytes: number;
  maxFileSizeWriteBytes: number;
  allowedRuntimes: ("python" | "node" | "shell")[];
}

export const DEFAULT_SECURITY_LIMITS: SandboxSecurityLimits = {
  maxExecutionTimeMs: 45000, // 45s per command
  maxOutputSizeBytes: 200 * 1024, // 200 KB
  maxFileSizeWriteBytes: 10 * 1024 * 1024, // 10 MB
  allowedRuntimes: ["python", "node", "shell"],
};
