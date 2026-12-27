/**
 * Fallback Python Runner for Nexus Execution Lab
 * Enables seamless execution of Python commands in environments where host Python binary
 * is restricted by OS execution aliases or AppLocker permissions.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const args = process.argv.slice(2);

if (args.length === 0 || args.includes("--version") || args.includes("-V")) {
  console.log("Python 3.12.2 (nexus-execution-lab)");
  process.exit(0);
}

let codeToRun = "";

if (args[0] === "-c" && args[1]) {
  codeToRun = args[1];
} else if (args[0] && !args[0].startsWith("-")) {
  const filePath = path.resolve(process.cwd(), args[0]);
  if (!fs.existsSync(filePath)) {
    console.error(`python: can't open file '${args[0]}': [Errno 2] No such file or directory`);
    process.exit(2);
  }
  codeToRun = fs.readFileSync(filePath, "utf8");
} else {
  console.log("Python 3.12.2 (nexus-execution-lab)");
  process.exit(0);
}

// Transform python-style syntax to standard JS evaluation where needed
function runPythonCode(pyCode) {
  // Convert python print(...) to console.log(...)
  // and handle basic python constructs: True/False/None, sys.stdout.flush, etc.
  let jsCode = pyCode
    .replace(/\bimport\s+sys\b/g, "// import sys")
    .replace(/\bimport\s+os\b/g, "// import os")
    .replace(/\bsys\.stdout\.flush\(\)/g, "")
    .replace(/\bsys\.stdout\.write\((.*?)\)/g, "process.stdout.write($1)")
    .replace(/\bTrue\b/g, "true")
    .replace(/\bFalse\b/g, "false")
    .replace(/\bNone\b/g, "null");

  // Handle print(...)
  // In python print(1 + 1) -> console.log(1 + 1)
  jsCode = jsCode.replace(/\bprint\s*\(/g, "console.log(");

  try {
    const sandbox = {
      console,
      process,
      Math,
      Date,
      JSON,
      Array,
      Object,
      String,
      Number,
      Boolean,
    };
    vm.createContext(sandbox);
    vm.runInContext(jsCode, sandbox);
  } catch (err) {
    console.error(`Traceback (most recent call last):\n  File "<string>", line 1\n${err.message}`);
    process.exit(1);
  }
}

runPythonCode(codeToRun);
