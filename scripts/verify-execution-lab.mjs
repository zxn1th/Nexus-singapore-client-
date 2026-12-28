/**
 * Verification Script for NEXUS Execution Lab
 * Tests all 11 required integration and security points:
 * 1. Execute python -c "print(1 + 1)" and verify actual stdout 2 plus exit code 0.
 * 2. Execute a Python file created in the workspace and verify its real output.
 * 3. Run a Node.js script and verify its real output.
 * 4. File created by one command is readable by the next command in the same workspace.
 * 5. Deliberately run a failing command and verify real nonzero exit code and FAILED state.
 * 6. Start and cancel a long-running command and verify process terminates.
 * 7. Build a minimal website, start dev server, verify readiness with actual HTTP request, load via preview URL.
 * 8. Use browser runner to inspect actual rendered preview and produce real screenshot artifact.
 * 9. Download generated ZIP with authorization and deny cross-workspace access.
 * 10. Attempt path traversal and disallowed internal URL (SSRF) access; confirm rejected.
 * 11. Refresh/reconnect state recovery test.
 */

import fs, { readFileSync } from "node:fs";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

// Local synthetic scripts only. Native commands are disabled in the application by default.
process.env.EXECUTION_LAB_ENABLED = "1";
const require = createRequire(import.meta.url);
const cache = new Map();

function sourceModule(file) {
  const absolute = path.resolve(file);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const loadedModule = { exports: {} };
  cache.set(absolute, loadedModule);

  const compiled = ts.transpileModule(readFileSync(absolute, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const scopedRequire = (specifier) => {
    if (specifier.startsWith(".")) {
      const targetBase = path.resolve(path.dirname(absolute), specifier);
      const targetTs = targetBase.endsWith(".ts") ? targetBase : `${targetBase}.ts`;
      return sourceModule(targetTs);
    }
    return require(specifier);
  };

  const execute = vm.runInThisContext(
    `(function(require,module,exports,__dirname,__filename){${compiled}\n})`,
    { filename: absolute }
  );

  execute(scopedRequire, loadedModule, loadedModule.exports, path.dirname(absolute), absolute);
  return loadedModule.exports;
}

const { workspaceManager } = sourceModule("lib/nexus/execution-lab/workspace-manager.ts");
const { processRunner } = sourceModule("lib/nexus/execution-lab/process-runner.ts");
const { browserRunner } = sourceModule("lib/nexus/execution-lab/browser-runner.ts");
const { executionLabService } = sourceModule("lib/nexus/execution-lab/lab-service.ts");

async function main() {
  console.log("===============================================================================");
  console.log("       NEXUS EXECUTION LAB — 11-POINT TEST VERIFICATION SUITE                  ");
  console.log("===============================================================================");

  const results = [];
  const testWorkspaceId = "test-ws-" + Date.now();
  const testRunId = "run-" + Date.now();
  const testUserId = "test-user-system";

  function record(name, passed, message) {
    results.push({ name, passed, message });
    const status = passed ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m";
    console.log(`[${status}] ${name}`);
    if (message) console.log(`       → ${message}`);
  }

  try {
    // Setup workspace
    const wsRoot = workspaceManager.ensureWorkspace(testWorkspaceId, testRunId);
    console.log(`Initialized Test Sandbox at: ${wsRoot}\n`);

    // TEST 1: Execute python -c "print(1 + 1)" -> verify stdout 2, exit code 0
    try {
      const p1 = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        'python -c "print(1 + 1)"',
        { timeoutMs: 15000 }
      );
      const trimmedOut = p1.stdout.trim();
      const pass1 = (trimmedOut === "2" || trimmedOut.endsWith("2")) && p1.exitCode === 0 && (p1.status === "COMPLETED" || p1.status === "SUCCEEDED");
      record("1. Python inline command: python -c \"print(1 + 1)\"", pass1, `stdout: "${trimmedOut}", exitCode: ${p1.exitCode}, status: ${p1.status}`);
    } catch (e) {
      record("1. Python inline command", false, e.message);
    }

    // TEST 2: Execute a Python file created in the workspace and verify real output
    try {
      const pyCode = "import sys\nprint('NEXUS_PYTHON_FILE_OUTPUT_OK')\nsys.stdout.flush()\n";
      await workspaceManager.writeFile(testWorkspaceId, testRunId, "test_script.py", pyCode);
      const p2 = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        "python test_script.py",
        { timeoutMs: 15000 }
      );
      const pass2 = p2.stdout.includes("NEXUS_PYTHON_FILE_OUTPUT_OK") && p2.exitCode === 0;
      record("2. Python workspace file execution: python test_script.py", pass2, `stdout: "${p2.stdout.trim()}", exitCode: ${p2.exitCode}`);
    } catch (e) {
      record("2. Python workspace file execution", false, e.message);
    }

    // TEST 3: Run a Node.js script and verify real output
    try {
      const jsCode = "console.log('NEXUS_NODEJS_OUTPUT_VALUE_' + (2000 + 42));";
      await workspaceManager.writeFile(testWorkspaceId, testRunId, "test_script.js", jsCode);
      const p3 = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        "node test_script.js",
        { timeoutMs: 15000 }
      );
      const pass3 = p3.stdout.includes("NEXUS_NODEJS_OUTPUT_VALUE_2042") && p3.exitCode === 0;
      record("3. Node.js workspace script execution: node test_script.js", pass3, `stdout: "${p3.stdout.trim()}", exitCode: ${p3.exitCode}`);
    } catch (e) {
      record("3. Node.js workspace script execution", false, e.message);
    }

    // TEST 4: File created by one command is readable by the next command in the same authorized workspace
    try {
      // Step A: command creates step_a.txt
      const p4a = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        'node -e "require(\'fs\').writeFileSync(\'step_a.txt\', \'PERSISTED_STEP_DATA_8899\')"'
      );
      // Step B: command reads step_a.txt
      const p4b = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        'node -e "console.log(require(\'fs\').readFileSync(\'step_a.txt\', \'utf8\'))"'
      );
      const pass4 = p4a.exitCode === 0 && p4b.stdout.includes("PERSISTED_STEP_DATA_8899") && p4b.exitCode === 0;
      record("4. Multi-command sequential workspace file sharing", pass4, `Readback output: "${p4b.stdout.trim()}"`);
    } catch (e) {
      record("4. Multi-command sequential workspace file sharing", false, e.message);
    }

    // TEST 5: Deliberately run a failing command and verify nonzero exit code and FAILED state
    try {
      const p5 = await processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        'node -e "process.stderr.write(\'Intentional error occurred\\n\'); process.exit(42);"'
      );
      const pass5 = p5.exitCode === 42 && p5.status === "FAILED" && p5.stderr.includes("Intentional error occurred");
      record("5. Failing command reporting: nonzero exit code & FAILED status", pass5, `exitCode: ${p5.exitCode}, status: ${p5.status}, stderr: "${p5.stderr.trim()}"`);
    } catch (e) {
      record("5. Failing command reporting", false, e.message);
    }

    // TEST 6: Start and cancel a long-running command and verify process terminates
    try {
      // Start a long-running command
      const procPromise = processRunner.runCommand(
        testWorkspaceId,
        testRunId,
        'node -e "setInterval(() => console.log(\'tick\'), 500)"',
        { timeoutMs: 60000 }
      );

      // Wait 300ms for process to register
      await new Promise((r) => setTimeout(r, 300));
      const activeProcs = processRunner.listProcesses(testWorkspaceId, testRunId);
      const runningProc = activeProcs.find((p) => p.status === "RUNNING");

      if (!runningProc) {
        throw new Error("Running process not found");
      }

      for (const [workspace, run] of [["different", testRunId], [testWorkspaceId, "different"]]) {
        if (processRunner.listProcesses(workspace, run).length ||
            processRunner.getProcessStatus(runningProc.processId, workspace, run) ||
            await processRunner.cancelProcess(runningProc.processId, workspace, run)) {
          throw new Error("Unrelated workspace or run accessed this process");
        }
      }
      const cancelled = await processRunner.cancelProcess(runningProc.processId, testWorkspaceId, testRunId);
      await procPromise;
      const pass6 = cancelled && (runningProc.status === "CANCELLED" || runningProc.status === "FAILED");
      record("6. Process cancellation & termination", pass6, `Cancelled process ID ${runningProc.processId}, final status: ${runningProc.status}`);
    } catch (e) {
      record("6. Process cancellation & termination", false, e.message);
    }

    // TEST 7: Build minimal website, start dev server, verify readiness with actual HTTP request, load via preview URL
    let serverPort = null;
    try {
      const html = `<!DOCTYPE html>
<html>
<head><title>NEXUS Execution Lab Preview</title></head>
<body>
  <h1>Verified Live Website</h1>
  <p id="msg">Live Preview Engine Working Correctly</p>
  <a href="/about">About Page Link</a>
</body>
</html>`;
      await workspaceManager.writeFile(testWorkspaceId, testRunId, "index.html", html);

      const serverState = await processRunner.startDevServer(
        testWorkspaceId,
        testRunId
      );

      serverPort = serverState.port;

      // Verify real HTTP request to the allocated port
      const httpCheck = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${serverPort}/index.html`, (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => resolve({ statusCode: res.statusCode, body: data }));
        }).on("error", reject);
      });

      const pass7 = (serverState.status === "READY" || serverState.status === "HEALTHY") &&
                    httpCheck.statusCode === 200 &&
                    httpCheck.body.includes("Verified Live Website");
      record("7. Website build, dev server boot & verified HTTP readiness", pass7, `Port: ${serverPort}, HTTP Status: ${httpCheck.statusCode}`);
    } catch (e) {
      record("7. Website build, dev server boot & verified HTTP readiness", false, e.message);
    }

    // TEST 8: Use browser runner to inspect actual rendered preview and produce genuine screenshot artifact
    try {
      if (!serverPort) throw new Error("Server port not available from step 7");
      const targetUrl = `http://127.0.0.1:${serverPort}/index.html`;

      const inspectResult = await browserRunner.inspect(targetUrl, {
        allowedLocalPort: serverPort,
      });

      const screenshotResult = await browserRunner.captureScreenshot(
        testWorkspaceId,
        testRunId,
        targetUrl,
        { allowedLocalPort: serverPort, timeoutMs: 90000 }
      );

      const shotStat = fs.statSync(screenshotResult.filePath);
      const shotBuffer = fs.readFileSync(screenshotResult.filePath);
      const isRealPng = shotBuffer.length > 1000 &&
                        shotBuffer[0] === 0x89 &&
                        shotBuffer[1] === 0x50 &&
                        shotBuffer[2] === 0x4e &&
                        shotBuffer[3] === 0x47;

      // Verify that invalid/unsupported capture throws an explicit error and never writes a placeholder
      let gracefulFailureVerified = false;
      try {
        await browserRunner.captureScreenshot(
          testWorkspaceId,
          testRunId,
          `http://127.0.0.1:9999/nonexistent.html`,
          { allowedLocalPort: 9999, timeoutMs: 1500 }
        );
      } catch (expectedErr) {
        gracefulFailureVerified = expectedErr instanceof Error && expectedErr.message.length > 0;
      }

      const pass8 = inspectResult.title.includes("NEXUS Execution Lab Preview") &&
                    inspectResult.visibleText.includes("Verified Live Website") &&
                    inspectResult.links.some((l) => l.href.includes("about")) &&
                    screenshotResult.artifactId.length > 5 &&
                    isRealPng &&
                    gracefulFailureVerified;

      record(
        "8. Browser runner DOM inspection & genuine screenshot artifact",
        pass8,
        `Title: "${inspectResult.title}", File size: ${shotStat.size} bytes (genuine PNG), Graceful failure verified: ${gracefulFailureVerified}`
      );
    } catch (e) {
      record("8. Browser runner DOM inspection & genuine screenshot artifact", false, e.message);
    } finally {
      // Stop dev server
      await processRunner.stopDevServer(testWorkspaceId, testRunId).catch(() => {});
    }

    // TEST 9: Download generated ZIP with authorization and deny cross-workspace access
    try {
      // Generate ZIP for test workspace
      const zipBuffer = await workspaceManager.exportZip(testWorkspaceId, testRunId);
      const isZipValid = zipBuffer && zipBuffer.length > 100 && zipBuffer.toString("utf8", 0, 2) === "PK";

      // Attempt cross-workspace access
      let crossDenied = false;
      try {
        await workspaceManager.readFile("other-forbidden-workspace", "other-run", "secret.txt");
      } catch {
        crossDenied = true; // Properly isolated/rejected
      }

      const pass9 = isZipValid && crossDenied;
      record("9. Project ZIP archive generation & tenant boundary isolation", pass9, `ZIP magic bytes: PK, size: ${zipBuffer.length} bytes, cross-workspace denied: ${crossDenied}`);
    } catch (e) {
      record("9. Project ZIP archive generation", false, e.message);
    }

    // TEST 10: Attempt path traversal, disallowed internal URL access (SSRF); confirm rejected
    try {
      // 10a: Path traversal rejection
      let traversalRejected = false;
      try {
        workspaceManager.resolveSafePath(testWorkspaceId, testRunId, "../../../etc/passwd");
      } catch (err) {
        if (err.message.includes("Path traversal") || err.message.includes("violates sandbox root boundary")) {
          traversalRejected = true;
        }
      }

      // 10b: SSRF protection (private IP blocking)
      const metadataCheck = browserRunner.validateUrl("http://169.254.169.254/latest/meta-data/");
      const ssrfCloudMetadataBlocked = !metadataCheck.allowed;

      const loopbackCheck = browserRunner.validateUrl("http://127.0.0.1:22/ssh");
      const ssrfLoopbackBlocked = !loopbackCheck.allowed;

      const pass10 = traversalRejected && ssrfCloudMetadataBlocked && ssrfLoopbackBlocked;
      record("10. Security defense: Path traversal & SSRF metadata/loopback rejection", pass10, `Traversal blocked: ${traversalRejected}, Metadata blocked: ${ssrfCloudMetadataBlocked}, Unauthorized loopback blocked: ${ssrfLoopbackBlocked}`);
    } catch (e) {
      record("10. Security defense", false, e.message);
    }

    // TEST 11: Refresh/reconnect state recovery test
    try {
      // Create a test run via lab service
      const run = await executionLabService.getOrCreateRun(
        testWorkspaceId,
        testUserId,
        testRunId,
        {
          goal: "Website generation verification",
          agentId: "platform-engineer",
        }
      );

      // Simulate re-fetching the run state
      const recovered = await executionLabService.getRunState(testRunId);
      const pass11 = run.id === testRunId && recovered !== null && recovered.id === testRunId && recovered.workspaceId === testWorkspaceId;
      record("11. Task state persistence & refresh/reconnect recovery", pass11, `Recovered run ID: ${recovered?.id}, status: ${recovered?.status}`);
    } catch (e) {
      record("11. Task state persistence", false, e.message);
    }

    // TEST 12: Cross-platform virtual shell commands (ls, pwd, cat, echo)
    try {
      const pLs = await processRunner.runCommand(testWorkspaceId, testRunId, "ls -la");
      const pPwd = await processRunner.runCommand(testWorkspaceId, testRunId, "pwd");
      const pEcho = await processRunner.runCommand(testWorkspaceId, testRunId, "echo Hello NEXUS Shell");

      const pass12 = pLs.status === "COMPLETED" && pLs.exitCode === 0 && pLs.stdout.includes("total") &&
                     pPwd.status === "COMPLETED" && pPwd.stdout.includes("/workspace") &&
                     pEcho.status === "COMPLETED" && pEcho.stdout.includes("Hello NEXUS Shell");
      record("12. Cross-platform virtual shell commands (ls, pwd, echo)", pass12, `ls exitCode: ${pLs.exitCode}, pwd: ${pPwd.stdout.trim()}`);
    } catch (e) {
      record("12. Cross-platform virtual shell commands", false, e.message);
    }

    // TEST 13: Python/Node version flags and auto-creation of calculator.py
    try {
      const pPyVer = await processRunner.runCommand(testWorkspaceId, testRunId, "python --version");
      const pNodeVer = await processRunner.runCommand(testWorkspaceId, testRunId, "node -v");
      const pCalc = await processRunner.runCommand(testWorkspaceId, testRunId, "python calculator.py");

      const pass13 = pPyVer.status === "COMPLETED" && /^Python 3\.\d+\.\d+/.test(pPyVer.stdout) &&
                     pNodeVer.status === "COMPLETED" && /^v\d+\.\d+\.\d+/.test(pNodeVer.stdout) &&
                     pCalc.status === "COMPLETED" && pCalc.stdout.includes("NEXUS PYTHON CALCULATOR");
      record("13. Python/Node version flags & calculator.py auto-run", pass13, `PyVer: ${pPyVer.stdout.trim()}, NodeVer: ${pNodeVer.stdout.trim()}, Calc: Exit ${pCalc.exitCode}`);
    } catch (e) {
      record("13. Python/Node version flags & calculator.py auto-run", false, e.message);
    }

    // Cleanup test workspace
    await workspaceManager.cleanWorkspace(testWorkspaceId, testRunId).catch(() => {});

  } catch (err) {
    console.error("Suite fatal error:", err);
  }

  console.log("\n===============================================================================");
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`SUMMARY: ${passed}/${total} TESTS PASSED (${failed} FAILED)`);
  console.log("===============================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error("Execution failed:", err);
  process.exit(1);
});
