"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { Writable } = require("node:stream");

const MAX_LOG_BYTES = 2 * 1024 * 1024;
const LOG_ARCHIVES = 2;

async function renameIfPresent(from, to) {
  try {
    await fs.rename(from, to);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function createRotatingLog(file, maxBytes = MAX_LOG_BYTES) {
  let handle;
  let size = 0;

  async function openLog() {
    await fs.mkdir(path.dirname(file), { recursive: true });
    handle = await fs.open(file, "a+", 0o600);
    size = (await handle.stat()).size;
  }

  async function append(chunk) {
    if (!handle) await openLog();
    // Keep the most recent bytes even if one diagnostic write exceeds the limit.
    const entry = chunk.subarray(Math.max(0, chunk.length - maxBytes));
    if (size && size + entry.length > maxBytes) {
      await fs.rm(`${file}.${LOG_ARCHIVES}`, { force: true });
      for (let index = LOG_ARCHIVES - 1; index >= 1; index--) {
        await renameIfPresent(`${file}.${index}`, `${file}.${index + 1}`);
      }
      if (size > maxBytes) {
        // A log from a build before rotation may have grown much larger.
        const tail = Buffer.alloc(maxBytes);
        const { bytesRead } = await handle.read(tail, 0, tail.length, size - tail.length);
        await fs.writeFile(`${file}.1`, tail.subarray(0, bytesRead), { mode: 0o600 });
        await handle.truncate(0);
        size = 0;
      } else {
        await handle.close();
        handle = undefined;
        await renameIfPresent(file, `${file}.1`);
        await openLog();
      }
    }
    await handle.appendFile(entry);
    size += entry.length;
  }

  return new Writable({
    write(chunk, _encoding, done) {
      append(chunk).then(() => done(), done);
    },
    destroy(error, done) {
      Promise.resolve(handle?.close()).then(() => done(error), (closeError) => done(error || closeError));
    },
  });
}

module.exports = { createRotatingLog };
