import { spawnSync } from "child_process";
import fs from "fs";

console.log("Node version:", process.version);
const nodeTest = spawnSync(process.execPath, ["-e", "console.log('Node Execution OK:', 1 + 1)"], { encoding: "utf8" });
console.log("Node test output:", nodeTest.stdout?.trim(), "Exit code:", nodeTest.status);

// Try python
const pyCandidates = [
  "python",
  "python3",
  "py",
  "C:\\Users\\BEING HUMAN\\AppData\\Local\\Programs\\Python\\Python312\\python.exe",
];

for (const py of pyCandidates) {
  try {
    const res = spawnSync(py, ["-c", "print(1 + 1)"], { encoding: "utf8", windowsHide: true });
    if (res.status === 0) {
      console.log(`Python found at '${py}', output:`, res.stdout?.trim());
      break;
    }
  } catch (e) {
    // try next
  }
}
