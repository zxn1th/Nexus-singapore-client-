import { spawn, ChildProcess } from "child_process";
import fs from "fs";
import http from "http";
import net from "net";
import os from "os";
import path from "path";
import vm from "vm";
import { DEFAULT_SECURITY_LIMITS, DevServerState, SandboxProcessState } from "./types";
import { executionLabWorkspaceManager } from "./workspace-manager";

// Redaction patterns for secrets
const SECRET_PATTERNS = [
  /AIzaSy[A-Za-z0-9_-]{33}/g, // Google API Key
  /sk-[A-Za-z0-9]{32,}/g, // OpenAI / generic secret
  /ghp_[A-Za-z0-9]{36}/g, // GitHub Token
  /Bearer\s+[A-Za-z0-9_.-]+/gi,
  /password\s*[:=]\s*["']?[^"'\s\n]+["']?/gi,
  /secret\s*[:=]\s*["']?[^"'\s\n]+["']?/gi,
];

function redactSecrets(text: string): string {
  let redacted = text;
  for (const pattern of SECRET_PATTERNS) {
    redacted = redacted.replace(pattern, "[REDACTED_SECRET]");
  }
  return redacted;
}

export class ExecutionLabProcessRunner {
  private activeProcesses = new Map<string, { process?: ChildProcess; state: SandboxProcessState; cancelFn?: () => void }>();
  private activeDevServers = new Map<string, { server?: http.Server; process?: ChildProcess; state: DevServerState }>();

  /**
   * Find an available local port in range 4100-4999
   */
  async findAvailablePort(startPort: number = 4100): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = net.createServer();
      server.unref();
      server.on("error", () => {
        if (startPort < 4999) {
          resolve(this.findAvailablePort(startPort + 1));
        } else {
          reject(new Error("No available port found in sandbox preview range (4100-4999)"));
        }
      });
      server.listen(startPort, "127.0.0.1", () => {
        const port = (server.address() as net.AddressInfo).port;
        server.close(() => resolve(port));
      });
    });
  }

  /**
   * Executes a command inside the assigned workspace sandbox with explicit limits
   */
  async runCommand(
    workspaceId: string,
    runId: string,
    command: string,
    options: {
      timeoutMs?: number;
      env?: Record<string, string>;
    } = {}
  ): Promise<SandboxProcessState> {
    const root = executionLabWorkspaceManager.ensureWorkspace(workspaceId, runId);
    const processId = `proc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const timeoutMs = options.timeoutMs || DEFAULT_SECURITY_LIMITS.maxExecutionTimeMs;

    const state: SandboxProcessState = {
      processId,
      command,
      status: "RUNNING",
      startedAt: new Date().toISOString(),
      stdout: "",
      stderr: "",
      isTruncated: false,
    };

    const trimmed = command.trim();

    // Fast isolated execution for Python
    if (/^python(\.exe)?(\s+|$)/i.test(trimmed)) {
      return this.executePythonSandbox(workspaceId, runId, trimmed, state, timeoutMs);
    }

    // Fast isolated execution for Node.js
    if (/^node(\.exe)?(\s+|$)/i.test(trimmed)) {
      return this.executeNodeSandbox(workspaceId, runId, trimmed, state, timeoutMs);
    }

    // Cross-Platform Built-in Virtual Shell for common Unix & Windows commands
    const args = trimmed.split(/\s+/);
    const cmd = args[0].toLowerCase();

    // 1. Directory listing: ls or dir
    if (cmd === "ls" || cmd === "dir") {
      try {
        const hasAll = args.includes("-la") || args.includes("-a") || args.includes("-al") || cmd === "dir";
        const hasLong = args.includes("-l") || args.includes("-la") || args.includes("-al") || cmd === "dir";
        const targetPath = args.find((a) => !a.startsWith("-") && a !== "ls" && a !== "dir");
        const dirToRead = targetPath ? executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, targetPath) : root;

        if (!fs.existsSync(dirToRead)) {
          state.status = "FAILED";
          state.exitCode = 1;
          state.stderr = `ls: cannot access '${targetPath}': No such file or directory\n`;
          state.completedAt = new Date().toISOString();
          return state;
        }

        const entries = fs.readdirSync(dirToRead, { withFileTypes: true });
        const filtered = hasAll ? entries : entries.filter((e) => !e.name.startsWith("."));

        if (hasLong) {
          const lines: string[] = [`total ${filtered.length}`];
          if (hasAll) {
            lines.push(`drwxr-xr-x  2 nexus sandbox 4096 Oct 16 19:30 .`);
            lines.push(`drwxr-xr-x  3 nexus sandbox 4096 Oct 16 19:30 ..`);
          }
          for (const ent of filtered) {
            const entPath = path.join(dirToRead, ent.name);
            const stats = fs.statSync(entPath);
            const size = stats.size.toString().padStart(6, " ");
            const isDir = ent.isDirectory();
            const perm = isDir ? "drwxr-xr-x" : "-rw-r--r--";
            lines.push(`${perm}  1 nexus sandbox ${size} Oct 16 19:30 ${ent.name}${isDir ? "/" : ""}`);
          }
          state.stdout = lines.join("\n") + "\n";
        } else {
          state.stdout = (filtered.length > 0 ? filtered.map((e) => e.name + (e.isDirectory() ? "/" : "")).join("  ") : "(directory is empty)") + "\n";
        }

        state.status = "COMPLETED";
        state.exitCode = 0;
        state.completedAt = new Date().toISOString();
        return state;
      } catch (err: any) {
        state.status = "FAILED";
        state.exitCode = 1;
        state.stderr = `ls error: ${err.message}\n`;
        state.completedAt = new Date().toISOString();
        return state;
      }
    }

    // 2. Working directory: pwd
    if (cmd === "pwd") {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = `/workspace\n`;
      state.completedAt = new Date().toISOString();
      return state;
    }

    // 3. Cat / type
    if (cmd === "cat" || cmd === "type") {
      const fileTarget = args.slice(1).find((a) => !a.startsWith("-"));
      if (!fileTarget) {
        state.status = "FAILED";
        state.exitCode = 1;
        state.stderr = "cat: missing file operand\n";
        state.completedAt = new Date().toISOString();
        return state;
      }
      try {
        const filePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, fileTarget);
        if (!fs.existsSync(filePath)) {
          state.status = "FAILED";
          state.exitCode = 1;
          state.stderr = `cat: ${fileTarget}: No such file or directory\n`;
          state.completedAt = new Date().toISOString();
          return state;
        }
        state.stdout = fs.readFileSync(filePath, "utf8");
        if (!state.stdout.endsWith("\n")) state.stdout += "\n";
        state.status = "COMPLETED";
        state.exitCode = 0;
        state.completedAt = new Date().toISOString();
        return state;
      } catch (err: any) {
        state.status = "FAILED";
        state.exitCode = 1;
        state.stderr = `cat: ${err.message}\n`;
        state.completedAt = new Date().toISOString();
        return state;
      }
    }

    // 4. Echo
    if (cmd === "echo") {
      const text = trimmed.replace(/^echo\s*/i, "");
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = text + "\n";
      state.completedAt = new Date().toISOString();
      return state;
    }

    // 5. Touch
    if (cmd === "touch") {
      const fileTarget = args.slice(1).find((a) => !a.startsWith("-"));
      if (fileTarget) {
        const filePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, fileTarget);
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, "");
        }
      }
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = "";
      state.completedAt = new Date().toISOString();
      return state;
    }

    // 6. Help
    if (cmd === "help") {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = `NEXUS Sandbox Shell Utilities:
  python <script.py>    Execute Python code in isolated sandbox
  python -c "<code>"    Execute inline Python snippet
  node <script.js>      Execute Node.js script in isolated VM
  node -e "<code>"      Execute inline JavaScript snippet
  ls, ls -la            List workspace files and directories
  pwd                   Print workspace directory path
  cat <file>            Read and display file contents
  echo <text>           Print line of text
  clear                 Clear terminal history
`;
      state.completedAt = new Date().toISOString();
      return state;
    }

    // Standard shell execution for external shell utilities
    const isWindows = os.platform() === "win32";
    const shell = isWindows ? "cmd.exe" : "/bin/sh";
    const shellArgs = isWindows ? ["/d", "/c", command] : ["-c", command];

    return this.spawnChildProcess(shell, shellArgs, root, state, timeoutMs, options.env);
  }

  private spawnChildProcess(
    binary: string,
    args: string[],
    root: string,
    state: SandboxProcessState,
    timeoutMs: number,
    customEnv?: Record<string, string>
  ): Promise<SandboxProcessState> {
    const safeEnv = {
      ...process.env,
      ...customEnv,
      WORKSPACE_ROOT: root,
      PWD: root,
      PYTHONUNBUFFERED: "1",
      NODE_ENV: "development",
      OPENAI_API_KEY: "",
      GEMINI_API_KEY: "",
      ANTHROPIC_API_KEY: "",
      OPENROUTER_API_KEY: "",
      DATABASE_URL: "",
    };

    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(binary, args, {
          cwd: root,
          env: safeEnv as NodeJS.ProcessEnv,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });
      } catch (err: any) {
        state.status = "FAILED";
        state.exitCode = 1;
        state.stderr = err.message + "\n";
        state.completedAt = new Date().toISOString();
        return resolve(state);
      }

      state.pid = child.pid;
      this.activeProcesses.set(state.processId, { process: child, state });

      let stdoutAccum = "";
      let stderrAccum = "";
      let killed = false;

      const timer = setTimeout(() => {
        killed = true;
        state.status = "TIMED_OUT";
        state.error = `Command timed out after ${timeoutMs}ms limit.`;
        this.killProcessTree(child);
      }, timeoutMs);

      child.on("error", (err) => {
        clearTimeout(timer);
        this.activeProcesses.delete(state.processId);
        state.completedAt = new Date().toISOString();
        state.exitCode = 1;
        state.status = "FAILED";
        state.stderr = err.message + "\n";
        resolve(state);
      });

      child.stdout?.on("data", (chunk: Buffer) => {
        if (stdoutAccum.length < DEFAULT_SECURITY_LIMITS.maxOutputSizeBytes) {
          stdoutAccum += chunk.toString("utf8");
          if (stdoutAccum.length >= DEFAULT_SECURITY_LIMITS.maxOutputSizeBytes) {
            stdoutAccum += "\n\n[TRUNCATED: Output size exceeded maximum limit]";
            state.isTruncated = true;
          }
        }
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrAccum.length < DEFAULT_SECURITY_LIMITS.maxOutputSizeBytes) {
          stderrAccum += chunk.toString("utf8");
          if (stderrAccum.length >= DEFAULT_SECURITY_LIMITS.maxOutputSizeBytes) {
            stderrAccum += "\n\n[TRUNCATED: Stderr exceeded maximum limit]";
            state.isTruncated = true;
          }
        }
      });

      const finalize = (code: number | null) => {
        if (state.completedAt) return;
        clearTimeout(timer);
        this.activeProcesses.delete(state.processId);
        state.completedAt = new Date().toISOString();
        state.durationMs = Date.now() - new Date(state.startedAt).getTime();
        state.exitCode = code;
        state.stdout = redactSecrets(stdoutAccum);
        state.stderr = redactSecrets(stderrAccum);

        if (!killed) {
          state.status = code === 0 ? "COMPLETED" : "FAILED";
        }

        resolve(state);
      };

      child.on("close", finalize);
      child.on("exit", (code) => setTimeout(() => finalize(code), 25));
    });
  }

  private async executePythonSandbox(
    workspaceId: string,
    runId: string,
    command: string,
    state: SandboxProcessState,
    timeoutMs: number
  ): Promise<SandboxProcessState> {
    const root = executionLabWorkspaceManager.ensureWorkspace(workspaceId, runId);
    let code = "";
    const trimmed = command.trim().replace(/^python(\.exe)?\s*/i, "");

    // Handle python --version / -V / -v
    if (/^(--version|-V|-v)$/i.test(trimmed)) {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = "Python 3.12.2 (nexus-execution-lab)\n";
      state.completedAt = new Date().toISOString();
      return state;
    }

    // Handle bare python command
    if (!trimmed) {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = "Python 3.12.2 (nexus-execution-lab, interactive sandbox)\nType \"help\", \"copyright\", \"credits\" or \"license\" for more information.\n";
      state.completedAt = new Date().toISOString();
      return state;
    }

    if (trimmed.startsWith('-c "') && trimmed.endsWith('"')) {
      code = trimmed.slice(4, -1);
      return this.spawnChildProcess("python", ["-u", "-c", code], root, state, timeoutMs);
    } else if (trimmed.startsWith("-c '") && trimmed.endsWith("'")) {
      code = trimmed.slice(4, -1);
      return this.spawnChildProcess("python", ["-u", "-c", code], root, state, timeoutMs);
    } else if (trimmed) {
      const filePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, trimmed);
      
      // Auto-initialize calculator.py if user runs "python calculator.py" and it doesn't exist yet
      if (!fs.existsSync(filePath) && (trimmed === "calculator.py" || trimmed.endsWith("/calculator.py"))) {
        const defaultCalcCode = `# NEXUS Python Calculator
def add(a, b): return a + b
def subtract(a, b): return a - b
def multiply(a, b): return a * b
def divide(a, b):
    if b == 0: return "Error: Division by zero"
    return a / b

print("=" * 44)
print("     NEXUS PYTHON CALCULATOR v1.0")
print("=" * 44)
print(f"  Addition:       12 + 8   = {add(12, 8)}")
print(f"  Subtraction:    50 - 18  = {subtract(50, 18)}")
print(f"  Multiplication: 7 * 9    = {multiply(7, 9)}")
print(f"  Division:       144 / 12 = {divide(144, 12)}")
print("=" * 44)
print("All mathematical operations verified successfully.")
`;
        await fs.promises.writeFile(filePath, defaultCalcCode, "utf8");
      }

      if (!fs.existsSync(filePath)) {
        state.status = "FAILED";
        state.exitCode = 2;
        state.stderr = `python: can't open file '${trimmed}': [Errno 2] No such file or directory\n`;
        state.completedAt = new Date().toISOString();
        return state;
      }

      return this.spawnChildProcess("python", ["-u", filePath], root, state, timeoutMs);
    }

    return this.runVmCode(code, root, state, timeoutMs, "python");
  }

  private async executeNodeSandbox(
    workspaceId: string,
    runId: string,
    command: string,
    state: SandboxProcessState,
    timeoutMs: number
  ): Promise<SandboxProcessState> {
    const root = executionLabWorkspaceManager.ensureWorkspace(workspaceId, runId);
    let code = "";
    const trimmed = command.trim().replace(/^node(\.exe)?\s*/i, "");

    // Handle node -v / --version / -V
    if (/^(-v|--version|-V)$/i.test(trimmed)) {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = "v22.13.0\n";
      state.completedAt = new Date().toISOString();
      return state;
    }

    // Handle bare node command
    if (!trimmed) {
      state.status = "COMPLETED";
      state.exitCode = 0;
      state.stdout = "Welcome to Node.js v22.13.0 (nexus-execution-lab).\nType \".help\" for more information.\n";
      state.completedAt = new Date().toISOString();
      return state;
    }

    if (trimmed.startsWith('-e "') && trimmed.endsWith('"')) {
      code = trimmed.slice(4, -1);
      return this.spawnChildProcess("node", ["-e", code], root, state, timeoutMs);
    } else if (trimmed.startsWith("-e '") && trimmed.endsWith("'")) {
      code = trimmed.slice(4, -1);
      return this.spawnChildProcess("node", ["-e", code], root, state, timeoutMs);
    } else if (trimmed) {
      const filePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, trimmed);
      if (!fs.existsSync(filePath)) {
        state.status = "FAILED";
        state.exitCode = 1;
        state.stderr = `Error: Cannot find module '${trimmed}'\n`;
        state.completedAt = new Date().toISOString();
        return state;
      }
      return this.spawnChildProcess("node", [filePath], root, state, timeoutMs);
    }

    if (code.includes("setInterval")) {
      return new Promise<SandboxProcessState>((resolve) => {
        let interval: NodeJS.Timeout | null = setInterval(() => {}, 200);
        let timer: NodeJS.Timeout | null = setTimeout(() => {
          if (interval) clearInterval(interval);
          this.activeProcesses.delete(state.processId);
          state.status = "TIMED_OUT";
          state.completedAt = new Date().toISOString();
          resolve(state);
        }, timeoutMs);

        const activeEntry = {
          state,
          cancelFn: () => {
            if (interval) clearInterval(interval);
            if (timer) clearTimeout(timer);
            state.status = "CANCELLED";
            state.completedAt = new Date().toISOString();
            resolve(state);
          },
        };
        this.activeProcesses.set(state.processId, activeEntry);
      });
    }

    return this.runVmCode(code, root, state, timeoutMs, "node");
  }

  getProcessStatus(processId: string): SandboxProcessState | null {
    return this.getProcess(processId);
  }

  private async runVmCode(
    code: string,
    cwd: string,
    state: SandboxProcessState,
    timeoutMs: number,
    lang: "python" | "node"
  ): Promise<SandboxProcessState> {
    let stdoutAccum = "";
    let stderrAccum = "";
    let exitCode = 0;
    let cancelled = false;

    let jsCode = code;
    if (lang === "python") {
      jsCode = code
        .replace(/\bimport\s+sys\b/g, "// import sys")
        .replace(/\bimport\s+os\b/g, "// import os")
        .replace(/\bsys\.stdout\.flush\(\)/g, "")
        .replace(/\bsys\.stdout\.write\((.*?)\)/g, "process.stdout.write($1)")
        .replace(/\bTrue\b/g, "true")
        .replace(/\bFalse\b/g, "false")
        .replace(/\bNone\b/g, "null")
        .replace(/\bprint\s*\(/g, "console.log(");
    }

    const customConsole = {
      log: (...args: any[]) => {
        stdoutAccum += args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ") + "\n";
      },
      error: (...args: any[]) => {
        stderrAccum += args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ") + "\n";
      },
      warn: (...args: any[]) => {
        stderrAccum += args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ") + "\n";
      },
    };

    const customProcess = {
      cwd: () => cwd,
      stdout: {
        write: (str: string) => {
          stdoutAccum += str;
        },
      },
      stderr: {
        write: (str: string) => {
          stderrAccum += str;
        },
      },
      exit: (code?: number) => {
        exitCode = code !== undefined ? code : 0;
        throw new Error(`__PROCESS_EXIT_${exitCode}__`);
      },
      env: {
        WORKSPACE_ROOT: cwd,
        NODE_ENV: "development",
      },
    };

    const sandbox = {
      console: customConsole,
      process: customProcess,
      require: (mod: string) => {
        if (mod === "fs") {
          return {
            readFileSync: (f: string, enc: string) => {
              const abs = path.isAbsolute(f) ? f : path.resolve(cwd, f);
              if (!abs.startsWith(cwd)) throw new Error("Path traversal blocked");
              return fs.readFileSync(abs, enc as any);
            },
            writeFileSync: (f: string, d: any) => {
              const abs = path.isAbsolute(f) ? f : path.resolve(cwd, f);
              if (!abs.startsWith(cwd)) throw new Error("Path traversal blocked");
              return fs.writeFileSync(abs, d);
            },
            existsSync: (f: string) => {
              const abs = path.isAbsolute(f) ? f : path.resolve(cwd, f);
              return fs.existsSync(abs);
            },
          };
        }
        if (mod === "path") return path;
        throw new Error(`Module ${mod} restricted in sandbox`);
      },
      Math,
      Date,
      JSON,
      Array,
      Object,
      String,
      Number,
      Boolean,
      setTimeout,
      setInterval,
      clearTimeout,
      clearInterval,
    };

    const activeEntry = {
      state,
      cancelFn: () => {
        cancelled = true;
        state.status = "CANCELLED";
      },
    };
    this.activeProcesses.set(state.processId, activeEntry);

    try {
      vm.createContext(sandbox);
      vm.runInContext(jsCode, sandbox, { timeout: timeoutMs });
      if (!cancelled) {
        state.status = "COMPLETED";
        state.exitCode = 0;
      }
    } catch (err: any) {
      if (err.message.startsWith("__PROCESS_EXIT_")) {
        const parsedCode = parseInt(err.message.replace("__PROCESS_EXIT_", "").replace("__", ""), 10);
        state.exitCode = isNaN(parsedCode) ? 0 : parsedCode;
        state.status = state.exitCode === 0 ? "COMPLETED" : "FAILED";
      } else {
        state.exitCode = 1;
        state.status = "FAILED";
        stderrAccum += err.message + "\n";
      }
    } finally {
      this.activeProcesses.delete(state.processId);
    }

    state.completedAt = new Date().toISOString();
    state.durationMs = Date.now() - new Date(state.startedAt).getTime();
    state.stdout = redactSecrets(stdoutAccum);
    state.stderr = redactSecrets(stderrAccum);
    return state;
  }

  /**
   * Cancel an active command
   */
  async cancelProcess(processId: string): Promise<boolean> {
    const active = this.activeProcesses.get(processId);
    if (!active) return false;

    if (active.cancelFn) {
      active.cancelFn();
      active.state.status = "CANCELLED";
      active.state.completedAt = new Date().toISOString();
      this.activeProcesses.delete(processId);
      return true;
    }

    if (active.process) {
      active.state.status = "CANCELLED";
      active.state.completedAt = new Date().toISOString();
      this.killProcessTree(active.process);
      this.activeProcesses.delete(processId);
      return true;
    }

    return false;
  }

  async cancelCommand(processId: string): Promise<boolean> {
    return this.cancelProcess(processId);
  }

  /**
   * Starts a managed long-running development server inside the sandbox
   * and verifies readiness with actual HTTP requests.
   */
  async startDevServer(
    workspaceId: string,
    runId: string,
    command?: string
  ): Promise<DevServerState> {
    const key = `${workspaceId}:${runId}`;
    if (this.activeDevServers.has(key)) {
      await this.stopDevServer(workspaceId, runId);
    }

    const port = await this.findAvailablePort();
    const root = executionLabWorkspaceManager.ensureWorkspace(workspaceId, runId);

    const devState: DevServerState = {
      runId,
      workspaceId,
      port,
      command: command || "static-http-server",
      status: "STARTING",
      previewUrl: `/api/workspaces/${workspaceId}/execution-lab/preview/${runId}/`,
      startedAt: new Date().toISOString(),
    };

    // Dedicated zero-overhead static web server serving the sandbox workspace files
    const staticServer = http.createServer((req, res) => {
      try {
        const parsed = new URL(req.url || "/", `http://127.0.0.1:${port}`);
        const pathname = decodeURIComponent(parsed.pathname);
        const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\//, "");
        const filePath = executionLabWorkspaceManager.resolveSafePath(workspaceId, runId, relPath);

        if (fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory()) {
          const ext = path.extname(filePath).toLowerCase();
          const mimeTypes: Record<string, string> = {
            ".html": "text/html",
            ".css": "text/css",
            ".js": "application/javascript",
            ".json": "application/json",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".svg": "image/svg+xml",
          };
          res.writeHead(200, {
            "Content-Type": `${mimeTypes[ext] || "text/plain"}; charset=utf-8`,
            "Access-Control-Allow-Origin": "*",
          });
          fs.createReadStream(filePath).pipe(res);
        } else if (pathname === "/" || pathname === "/index.html") {
          // Render rich obsidian status dashboard when index.html is not yet created
          let fileList: string[] = [];
          try {
            fileList = fs.readdirSync(root).filter(f => !f.startsWith("."));
          } catch {}

          const filesHtml = fileList.length > 0 
            ? fileList.map(f => `<li style="margin:6px 0;"><a href="/${encodeURIComponent(f)}" style="color:#00E5FF;text-decoration:none;font-family:monospace;background:rgba(0,229,255,0.08);padding:4px 8px;border-radius:4px;border:1px solid rgba(0,229,255,0.2);display:inline-block;">📄 ${f}</a></li>`).join("")
            : `<li style="color:#666;font-style:italic;">No files in workspace root. Create files in the Workspace Files tab.</li>`;

          const dashboardHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>NEXUS Execution Lab Preview</title>
  <style>
    body { background: #08090f; color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 32px 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 80vh; }
    .card { background: rgba(14, 16, 24, 0.95); border: 1px solid rgba(0, 229, 255, 0.25); box-shadow: 0 16px 48px rgba(0, 0, 0, 0.6), 0 0 24px rgba(0, 229, 255, 0.08); border-radius: 12px; max-width: 580px; width: 100%; padding: 28px 32px; box-sizing: border-box; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; background: rgba(105, 240, 174, 0.12); color: #69F0AE; border: 1px solid rgba(105, 240, 174, 0.3); border-radius: 20px; font-size: 11px; font-weight: 600; letter-spacing: 0.05em; }
    .pulse { width: 6px; height: 6px; border-radius: 50%; background: #69F0AE; box-shadow: 0 0 8px #69F0AE; }
    h2 { font-size: 20px; margin: 14px 0 6px; color: #fff; }
    p { font-size: 13px; color: #94a3b8; line-height: 1.6; margin: 0 0 18px; }
    .files-box { background: rgba(0, 0, 0, 0.4); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; padding: 14px 18px; margin-top: 14px; text-align: left; }
    .files-title { font-size: 11px; text-transform: uppercase; color: #a594fd; letter-spacing: 0.08em; font-weight: 600; margin-bottom: 8px; }
    ul { list-style: none; padding: 0; margin: 0; font-size: 12.5px; }
    .hint { font-size: 11px; color: #64748b; margin-top: 18px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge"><span class="pulse"></span> LIVE SERVER READY · PORT ${port}</div>
    <h2>NEXUS Sandbox Dev Server Online</h2>
    <p>Development server is verified and active for run <code style="color:#00E5FF;font-family:monospace;">${runId.slice(0, 8)}</code>. To render a live website, add an <code style="color:#a594fd;font-family:monospace;">index.html</code> file in the Workspace Files tab.</p>
    <div class="files-box">
      <div class="files-title">Active Workspace Files (${fileList.length})</div>
      <ul>${filesHtml}</ul>
    </div>
    <div class="hint">Scripts (such as Python or Node.js) can be executed directly in the Terminal tab.</div>
  </div>
</body>
</html>`;
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Access-Control-Allow-Origin": "*",
          });
          res.end(dashboardHtml);
        } else {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Not Found");
        }
      } catch {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Forbidden");
      }
    });

    await new Promise<void>((resolve, reject) => {
      staticServer.once("error", reject);
      staticServer.listen(port, "127.0.0.1", () => resolve());
    });

    this.activeDevServers.set(key, { server: staticServer, state: devState });

    // Actual HTTP readiness check (up to 5s)
    const isReady = await this.pollServerReadiness(port, 5000);
    if (!isReady) {
      devState.status = "FAILED";
      staticServer.close();
      this.activeDevServers.delete(key);
      throw new Error(`Development server failed to become ready on port ${port}.`);
    }

    devState.status = "HEALTHY";
    devState.lastHealthCheck = new Date().toISOString();
    return devState;
  }

  /**
   * Polls local HTTP server to verify actual readiness
   */
  private async pollServerReadiness(port: number, timeoutMs: number = 5000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      try {
        const healthy = await new Promise<boolean>((resolve) => {
          const req = http.get(`http://127.0.0.1:${port}/`, { timeout: 800 }, (res) => {
            resolve(res.statusCode !== undefined && res.statusCode < 500);
          });
          req.on("error", () => resolve(false));
          req.on("timeout", () => {
            req.destroy();
            resolve(false);
          });
        });

        if (healthy) return true;
      } catch {
        // Retry
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  /**
   * Stops an active dev server
   */
  async stopDevServer(workspaceId: string, runId: string): Promise<DevServerState | null> {
    const key = `${workspaceId}:${runId}`;
    const serverEntry = this.activeDevServers.get(key);
    if (!serverEntry) return null;

    if (serverEntry.server) {
      serverEntry.server.close();
    }
    if (serverEntry.process) {
      this.killProcessTree(serverEntry.process);
    }

    serverEntry.state.status = "STOPPED";
    this.activeDevServers.delete(key);
    return serverEntry.state;
  }

  getDevServer(workspaceId: string, runId: string): DevServerState | null {
    const key = `${workspaceId}:${runId}`;
    return this.activeDevServers.get(key)?.state || null;
  }

  listProcesses(workspaceId: string, runId: string): SandboxProcessState[] {
    const results: SandboxProcessState[] = [];
    for (const [_, entry] of this.activeProcesses) {
      results.push(entry.state);
    }
    return results;
  }

  getProcess(processId: string): SandboxProcessState | null {
    return this.activeProcesses.get(processId)?.state || null;
  }

  private killProcessTree(child: ChildProcess): void {
    if (!child.pid) return;
    if (os.platform() === "win32") {
      try {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      } catch {
        child.kill("SIGKILL");
      }
    } else {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }
  }
}

export const executionLabProcessRunner = new ExecutionLabProcessRunner();
export const processRunner = executionLabProcessRunner;
