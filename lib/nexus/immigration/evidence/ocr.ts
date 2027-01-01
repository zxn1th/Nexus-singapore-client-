import { execFile } from "node:child_process";
import path from "node:path";
import type { EvidencePage } from "./rules";

const readBudgetMs = 24_000;
const maxPageText = 30_000;

function localTool(tool: string, args: string[], bytes: Buffer, timeout: number, maxBuffer: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const failure = () => reject(new Error("Local document recognition unavailable."));
    if (!path.isAbsolute(tool) || timeout <= 0) return failure();
    const child = execFile(tool, args, {
      encoding: "buffer", timeout, killSignal: "SIGKILL", maxBuffer, windowsHide: true,
      env: { NODE_ENV: "production", LANG: "C", OMP_THREAD_LIMIT: "1", ...(process.platform === "win32" && { SystemRoot: process.env.SystemRoot }) },
    }, (error, stdout) => error ? failure() : resolve(stdout));
    if (!child.stdin) return failure();
    child.stdin.on("error", failure);
    child.stdin.end(bytes);
  });
}

export function readOcrTsv(tsv: string, page: number): EvidencePage {
  const lines = new Map<string, string[]>();
  let confidence = 1;
  for (const row of tsv.split(/\r?\n/)) {
    const cells = row.split("\t");
    const score = Number(cells[10]);
    const word = cells.slice(11).join(" ").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim();
    if (cells[0] !== "5" || !word || !cells[10] || !Number.isFinite(score) || score < 0 || score > 100) continue;
    const key = cells.slice(1, 5).join(":");
    const line = lines.get(key) ?? [];
    line.push(word);
    lines.set(key, line);
    confidence = Math.min(confidence, score / 100);
  }
  const text = [...lines.values()].map(words => words.join(" ")).join("\n").slice(0, maxPageText);
  return { page, text, method: "LOCAL_OCR", confidence: text ? confidence : 0 };
}

/** Run only after the upload scanner succeeds. Input and OCR output stay on the host. */
export async function recognizeScannedPages(bytes: Buffer, pages: EvidencePage[], pdf: boolean) {
  const engine = process.env.NEXUS_CASE_OCR_EXECUTABLE;
  const renderer = process.env.NEXUS_CASE_PDF_RENDER_EXECUTABLE;
  const model = process.env.NEXUS_CASE_OCR_DATA;
  if (!engine || (pdf && !renderer)) return pages;
  if (model && !path.isAbsolute(model)) return pages;
  const stop = Date.now() + readBudgetMs;
  const result: EvidencePage[] = [];
  for (const page of pages) {
    if (/[\p{L}\p{N}]{2}/u.test(page.text) || stop <= Date.now()) {
      result.push(page);
      continue;
    }
    try {
      const image = pdf ? await localTool(renderer!, [
        "-f", String(page.page), "-l", String(page.page), "-scale-to", "2200", "-singlefile", "-png", "-",
      ], bytes, Math.min(8_000, stop - Date.now()), 8_000_000) : bytes;
      const tsv = await localTool(engine, [
        "stdin", "stdout", "-l", "eng", "--psm", "6", ...(model ? ["--tessdata-dir", model] : []), "tsv",
      ], image, Math.min(10_000, stop - Date.now()), 500_000);
      result.push(readOcrTsv(tsv.toString("utf8"), page.page));
    } catch {
      result.push(page);
    }
  }
  return result;
}
