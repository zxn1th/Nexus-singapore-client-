"use strict";

const fs = require("node:fs");
const path = require("node:path");

let stream = null;
let filePath = null;

function init(logsDir, name = "main.log") {
  fs.mkdirSync(logsDir, { recursive: true });
  filePath = path.join(logsDir, name);
  stream = fs.createWriteStream(filePath, { flags: "a" });
}

function format(value) {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function write(level, args) {
  const line = `${new Date().toISOString()} [${level}] ${args.map(format).join(" ")}\n`;
  if (stream) stream.write(line);
  try {
    (level === "ERROR" ? process.stderr : process.stdout).write(line);
  } catch {
    // A packaged GUI process on Windows may have no console; the file log is the source of truth.
  }
}

module.exports = {
  init,
  info: (...args) => write("INFO", args),
  warn: (...args) => write("WARN", args),
  error: (...args) => write("ERROR", args),
  get file() {
    return filePath;
  },
};
