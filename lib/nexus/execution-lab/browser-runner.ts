import fs from "fs";
import path from "path";
import http from "http";
import https from "https";
import { URL } from "url";
import os from "os";
import { execFile } from "child_process";
import { BrowserInspectionResult } from "./types";
import { executionLabWorkspaceManager } from "./workspace-manager";

// Reserved / Private IP checks for SSRF protection
const PRIVATE_IP_RANGES = [
  /^127\./, // 127.0.0.0/8 Loopback
  /^10\./, // 10.0.0.0/8 Private
  /^192\.168\./, // 192.168.0.0/16 Private
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./, // 172.16.0.0/12 Private
  /^169\.254\./, // 169.254.0.0/16 Link-local / Cloud metadata (e.g. 169.254.169.254)
  /^0\./,
];

export class ExecutionLabBrowserRunner {
  /**
   * Validates URLs against SSRF vulnerabilities
   * Allows internal sandbox preview routes explicitly, while strictly blocking
   * private network / cloud metadata escapes for external requests.
   */
  validateUrl(rawUrl: string, allowedLocalPort?: number): { allowed: boolean; reason?: string } {
    try {
      const parsed = new URL(rawUrl);

      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return { allowed: false, reason: `Protocol ${parsed.protocol} is forbidden. Only HTTP/HTTPS is allowed.` };
      }

      const hostname = parsed.hostname.toLowerCase();

      // Check if it's the authorized sandbox preview port on loopback
      const port = parsed.port ? parseInt(parsed.port, 10) : parsed.protocol === "https:" ? 443 : 80;
      if (allowedLocalPort && (hostname === "localhost" || hostname === "127.0.0.1") && port === allowedLocalPort) {
        return { allowed: true };
      }

      // Check for loopback / localhost
      if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "0.0.0.0") {
        return { allowed: false, reason: "Access to loopback/localhost is prohibited to prevent SSRF." };
      }

      // Check for metadata hostnames
      if (hostname.includes("metadata.google") || hostname.includes("169.254.169.254")) {
        return { allowed: false, reason: "Access to cloud instance metadata service is prohibited." };
      }

      // Check against private IP regex
      for (const rx of PRIVATE_IP_RANGES) {
        if (rx.test(hostname)) {
          return { allowed: false, reason: `Access to private IP space (${hostname}) is prohibited.` };
        }
      }

      return { allowed: true };
    } catch {
      return { allowed: false, reason: `Malformed URL: ${rawUrl}` };
    }
  }

  /**
   * Fetches, inspects, and extracts structured metadata, visible text, and links from a web page
   */
  async inspect(
    targetUrl: string,
    options: {
      timeoutMs?: number;
      allowedLocalPort?: number;
    } = {}
  ): Promise<BrowserInspectionResult> {
    const validation = this.validateUrl(targetUrl, options.allowedLocalPort);
    if (!validation.allowed) {
      throw new Error(`SSRF Blocked: ${validation.reason}`);
    }

    const timeoutMs = options.timeoutMs || 10000;
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === "https:" ? https : http;

    return new Promise((resolve, reject) => {
      const req = client.get(
        targetUrl,
        {
          headers: {
            "User-Agent": "NEXUS-ExecutionLab-Agent/1.0",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          },
          timeout: timeoutMs,
        },
        (res) => {
          let html = "";
          res.setEncoding("utf8");

          res.on("data", (chunk) => {
            if (html.length < 500 * 1024) {
              html += chunk;
            }
          });

          res.on("end", () => {
            const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            const title = titleMatch ? titleMatch[1].trim() : "Untitled Page";

            // Extract links
            const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi;
            const links: Array<{ text: string; href: string }> = [];
            let match: RegExpExecArray | null;

            while ((match = linkRegex.exec(html)) !== null && links.length < 30) {
              const href = match[1];
              const text = match[2].replace(/<[^>]+>/g, "").trim();
              if (text && !href.startsWith("#") && !href.startsWith("javascript:")) {
                links.push({ text, href });
              }
            }

            // Extract visible text (strip script, style, and HTML tags)
            const cleanedText = html
              .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
              .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
              .replace(/<[^>]+>/g, " ")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 3000);

            // Extract meta tags
            const meta: Record<string, string> = {};
            const metaRegex = /<meta[^>]+(?:name|property)=["']([^"']+)["'][^>]+content=["']([^"']+)["']/gi;
            let metaMatch: RegExpExecArray | null;
            while ((metaMatch = metaRegex.exec(html)) !== null) {
              meta[metaMatch[1]] = metaMatch[2];
            }

            resolve({
              url: targetUrl,
              title,
              status: res.statusCode || 200,
              visibleText: cleanedText,
              links,
              meta,
              timestamp: new Date().toISOString(),
            });
          });
        }
      );

      req.on("error", (err) => reject(new Error(`Browser inspect failed: ${err.message}`)));
      req.on("timeout", () => {
        req.destroy();
        reject(new Error(`Browser inspect timed out after ${timeoutMs}ms`));
      });
    });
  }

  /**
   * Discovers an installed Chromium/Chrome/Edge browser binary on the host system.
   */
  getBrowserExecutable(): string | null {
    if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
      return process.env.CHROME_BIN;
    }
    if (process.env.PUPPETEER_EXECUTABLE_PATH && fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)) {
      return process.env.PUPPETEER_EXECUTABLE_PATH;
    }

    const platform = process.platform;
    const candidates: string[] = [];

    if (platform === "win32") {
      const programFiles = process.env["ProgramFiles"] || "C:\\Program Files";
      const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
      const localAppData = process.env["LocalAppData"] || "";

      candidates.push(
        path.join(programFiles, "Google\\Chrome\\Application\\chrome.exe"),
        path.join(programFilesX86, "Google\\Chrome\\Application\\chrome.exe"),
        path.join(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
        path.join(programFilesX86, "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(programFiles, "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(localAppData, "Microsoft\\Edge\\Application\\msedge.exe")
      );
    } else if (platform === "darwin") {
      candidates.push(
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium"
      );
    } else {
      candidates.push(
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/microsoft-edge",
        "/snap/bin/chromium"
      );
    }

    for (const c of candidates) {
      if (fs.existsSync(c)) {
        return c;
      }
    }
    return null;
  }

  isScreenshotSupported(): boolean {
    return Boolean(this.getBrowserExecutable());
  }

  /**
   * Captures a real screenshot of the page using headless Chromium/Chrome/Edge
   * and stores it in the workspace artifacts directory.
   */
  async captureScreenshot(
    arg1: string,
    arg2: string,
    arg3: string,
    options: { allowedLocalPort?: number; timeoutMs?: number } = {}
  ): Promise<{ artifactId: string; filePath: string; relativeUrl: string }> {
    let targetUrl: string;
    let workspaceId: string;
    let runId: string;

    if (arg1.startsWith("http://") || arg1.startsWith("https://")) {
      targetUrl = arg1;
      workspaceId = arg2;
      runId = arg3;
    } else {
      workspaceId = arg1;
      runId = arg2;
      targetUrl = arg3;
    }

    const validation = this.validateUrl(targetUrl, options.allowedLocalPort);
    if (!validation.allowed) {
      throw new Error(`SSRF Blocked: ${validation.reason}`);
    }

    // Inspect the target URL to ensure network reachability and HTTP readiness
    await this.inspect(targetUrl, options);

    const browserExe = this.getBrowserExecutable();
    if (!browserExe) {
      throw new Error(
        "Screenshot capture unavailable: No supported browser engine (Chrome, Chromium, or Edge) detected in host environment."
      );
    }

    const root = executionLabWorkspaceManager.ensureWorkspace(workspaceId, runId);
    const artifactsDir = path.join(root, "artifacts");
    if (!fs.existsSync(artifactsDir)) {
      fs.mkdirSync(artifactsDir, { recursive: true });
    }

    const artifactId = `shot_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const fileName = `screenshot_${Date.now()}.png`;
    const targetFile = path.resolve(artifactsDir, fileName);

    const timeoutMs = options.timeoutMs || 45000;
    const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-browser-"));

    try {
      await new Promise<void>((resolve, reject) => {
        execFile(
          browserExe,
          [
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-sync",
            "--disable-dev-shm-usage",
            "--password-store=basic",
            "--use-mock-keychain",
            "--disable-extensions",
            `--user-data-dir=${tempProfileDir}`,
            "--window-size=1280,800",
            `--screenshot=${targetFile}`,
            targetUrl,
          ],
          {
            timeout: timeoutMs,
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024,
          },
          (error, _stdout, stderr) => {
            if (error) {
              if (error.killed || error.code === "ETIMEDOUT") {
                return reject(new Error(`Screenshot capture timed out after ${timeoutMs}ms.`));
              }
              return reject(new Error(`Screenshot capture failed (${error.signal || error.code || "browser error"}).`));
            }
            if (!fs.existsSync(targetFile)) {
              const errDetail = stderr?.toString().trim() || "";
              return reject(
                new Error(
                  `Screenshot capture failed: Browser exited without generating an image file. ${errDetail.slice(0, 150)}`
                )
              );
            }
            resolve();
          }
        );
      });
    } finally {
      try {
        fs.rmSync(tempProfileDir, { recursive: true, force: true });
      } catch {}
    }

    const stat = fs.statSync(targetFile);
    if (stat.size < 100) {
      try {
        fs.unlinkSync(targetFile);
      } catch {}
      throw new Error(`Screenshot capture failed: Output file is corrupt or empty (${stat.size} bytes).`);
    }

    // Validate PNG signature (0x89, 0x50, 0x4E, 0x47)
    const headerBuf = Buffer.alloc(4);
    const fd = fs.openSync(targetFile, "r");
    fs.readSync(fd, headerBuf, 0, 4, 0);
    fs.closeSync(fd);

    if (
      headerBuf[0] !== 0x89 ||
      headerBuf[1] !== 0x50 ||
      headerBuf[2] !== 0x4e ||
      headerBuf[3] !== 0x47
    ) {
      try {
        fs.unlinkSync(targetFile);
      } catch {}
      throw new Error("Screenshot capture failed: Output file is not a valid PNG image.");
    }

    return {
      artifactId,
      filePath: targetFile,
      relativeUrl: `/api/workspaces/${workspaceId}/execution-lab/files/content?runId=${runId}&path=artifacts/${fileName}`,
    };
  }
}

export const executionLabBrowserRunner = new ExecutionLabBrowserRunner();
export const browserRunner = executionLabBrowserRunner;
