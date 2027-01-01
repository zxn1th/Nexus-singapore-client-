import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { recognizeScannedPages } from "./ocr";
import { syntheticFixtures } from "./fixtures";
import { extractFacts, type EvidencePage } from "./rules";

export const MAX_EVIDENCE_BYTES = 5_000_000;
export const digestOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const fixtureDigests = new Set(Object.values(syntheticFixtures()).map(digestOf));
const pngHeader = Buffer.from("89504e470d0a1a0a", "hex");

function checkedType(bytes: Buffer, filename: string, mime: string) {
  if (!bytes.length || bytes.length > MAX_EVIDENCE_BYTES) throw new Error("Use a nonempty file up to 5 MB.");
  if (!/^[^/\\\p{Cc}\p{Cf}]{1,180}$/u.test(filename)) throw new Error("Use a simple file name.");
  if (mime === "application/pdf" && /\.pdf$/i.test(filename) &&
      bytes.subarray(0, 5).toString("latin1") === "%PDF-" && /%%EOF\s*$/.test(bytes.subarray(-128).toString("latin1"))) return "pdf";
  if (bytes.length >= 4 && mime === "image/jpeg" && /\.jpe?g$/i.test(filename) && bytes.readUInt16BE(0) === 0xffd8 &&
      bytes[2] === 0xff && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) return "jpeg";
  if (mime === "image/png" && /\.png$/i.test(filename) && bytes.subarray(0, 8).equals(pngHeader) &&
      bytes.subarray(-8, -4).toString("latin1") === "IEND") return "png";
  throw new Error("Choose a PDF, JPEG or PNG with matching file name, type and contents.");
}

/** Send quarantined bytes through stdin only. Missing, stale, timed out or ambiguous scanner results are failures. */
export function scanClamAv(bytes: Buffer, executable = "clamscan"): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new Error("Scanner unavailable or inconclusive. Keep this file quarantined and retry."));
    const process = execFile(executable, [
      "--stdout", "--no-summary", "--alert-exceeds-max", "--alert-encrypted", "--fail-if-cvd-older-than=3", "-",
    ], { timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 4096, windowsHide: true }, (error, stdout, stderr) => {
      if (error?.code === 1) return reject(new Error("Scanner rejected this document. Do not reuse this copy."));
      if (error || stderr.trim() || !/^(?:stdin|stream): OK$/i.test(stdout.trim())) return failed();
      resolve();
    });
    if (!process.stdin) return failed();
    process.stdin.on("error", failed);
    process.stdin.end(bytes);
  });
}

function pdfPages(bytes: Buffer): Promise<EvidencePage[]> {
  return new Promise((resolve, reject) => {
    // Fixed entrypoint copied by Next standalone tracing. Do not inherit a
    // debugger, Node preloads, provider credentials or log streams.
    const worker = new Worker(path.join(process.cwd(), "lib/nexus/immigration/evidence/parse-worker.mjs"), {
      workerData: bytes, execArgv: [], env: {}, stdout: true, stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 160, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
    });
    worker.stdout.resume();
    worker.stderr.resume();
    const timer = setTimeout(fail, 15_000);
    function fail() {
      clearTimeout(timer);
      void worker.terminate();
      reject(new Error("Cannot safely read this PDF. Check the file, page limit (30), encryption and parser availability."));
    }
    worker.once("error", fail);
    worker.once("exit", code => { if (code !== 0) fail(); });
    worker.once("message", (pages: EvidencePage[] | null) => {
      if (!pages?.length) return fail();
      clearTimeout(timer);
      resolve(pages);
    });
  });
}

async function imagePages(bytes: Buffer, format: "jpeg" | "png"): Promise<EvidencePage[]> {
  try {
    const { default: sharp } = await import("sharp");
    const input = sharp(bytes, { failOn: "warning", limitInputPixels: 12_000_000 });
    const metadata = await input.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) !== 1) throw new Error();
    await input.timeout({ seconds: 8 }).raw().toBuffer();
    return [{ page: 1, text: "" }];
  } catch {
    throw new Error("Cannot safely decode this image. Use a valid single image up to 12 megapixels.");
  }
}

export async function scanAndExtract(bytes: Buffer, filename: string, mimeType: string, mode: "fixture" | "clamav" = "clamav", itemLabel = "") {
  const type = checkedType(bytes, filename, mimeType);
  const digest = digestOf(bytes);
  if (mode === "fixture") {
    if (!fixtureDigests.has(digest)) throw new Error("Demo mode accepts only the supplied synthetic files. No malware scanner is active.");
  } else if (mode === "clamav") {
    await scanClamAv(bytes);
  } else {
    throw new Error("Select a supported document scanner.");
  }
  const decoded = type === "pdf" ? await pdfPages(bytes) : await imagePages(bytes, type);
  const pages = mode === "clamav" ? await recognizeScannedPages(bytes, decoded, type === "pdf") : decoded;
  return { digest, pages, ...extractFacts(pages, itemLabel), scan: mode === "fixture" ? "FIXTURE_ALLOWLIST" : "CLAMAV" };
}
