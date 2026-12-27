// Single document per worker. Bytes arrive via structured clone and are
// never interpreted as a URL, path, command line, program or instructions.
import { parentPort, workerData } from "node:worker_threads";
import { getDocumentProxy } from "unpdf";

async function readPages() {
  const pdf = await getDocumentProxy(workerData, {
    stopAtErrors: true,
    disableAutoFetch: true,
    useWasm: false,
    useSystemFonts: false,
    maxImageSize: 12_000_000,
    verbosity: 0,
  });
  try {
    if (pdf.numPages < 1 || pdf.numPages > 30) throw new Error("Page limit");
    const pages = [];
    let total = 0;
    for (let page = 1; page <= pdf.numPages; page++) {
      const source = await pdf.getPage(page);
      const { items } = await source.getTextContent();
      let text = "";
      for (const item of items) {
        if (typeof item.str !== "string") continue;
        text += item.str + (item.hasEOL ? "\n" : "");
        if (text.length > 30_000) throw new Error("Page text limit");
      }
      total += text.length;
      if (total > 150_000) throw new Error("Document text limit");
      pages.push({ page, text: text.replace(/[\p{Cc}\p{Cf}]/gu, c => c === "\n" ? c : " ").trim() });
      source.cleanup();
    }
    return pages;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

try {
  parentPort.postMessage(await readPages());
} catch {
  // Deliberately withhold all PDF.js exceptions, which may quote file contents.
  parentPort.postMessage(null);
}
