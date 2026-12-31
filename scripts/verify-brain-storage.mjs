// All source files and the private index live under a disposable application directory.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const previousDirectory = process.cwd();
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "nexus-brain-storage-")));
try {
  process.chdir(tmp);
  const { secondBrainStore: store } = await import("../lib/nexus/second-brain/store.ts");
  const { secondBrainRetrieval: retrieval } = await import("../lib/nexus/second-brain/retrieval.ts");
  const userId = "reader";
  const workspaceId = "storage_test";
  const root = path.join(tmp, "data", "second-brain");
  const dir = path.join(root, workspaceId);
  const index = path.join(dir, "documents.json");
  const input = {
    workspaceId, userId, title: "Sample", sourceType: "TEXT_NOTE", fileFormat: "md",
    buffer: Buffer.from("# Weekday hours\n\nOpen Monday through Friday."),
    collection: "Notes", tags: ["hours"], sourceUrl: "https://example.invalid/",
  };
  const search = query => retrieval.search({ workspaceId, userId, query });
  const doc = await store.ingestDocument(input);
  const original = path.join(dir, "files", doc.id + ".md");
  const chunks = path.join(dir, "chunks", doc.id + ".json");
  assert.equal(doc.status, "INDEXED");
  assert.equal((await search("Monday"))[0].documentId, doc.id);
  const { secondBrainSearchTool } = await import("../lib/ai/tools/implementations/second-brain.tool.ts");
  const query = { query: "Monday" };
  const { results } = await secondBrainSearchTool.execute({ workspaceId, userId }, query);
  assert.equal(results[0].title, input.title);
  const hit = store.getChunks(workspaceId, results[0].documentId)[results[0].chunkIndex];
  assert.equal(hit.workspaceId, workspaceId);
  assert.ok(hit.content.includes("Monday"));
  assert.deepEqual((await secondBrainSearchTool.execute({ workspaceId: "other", userId }, query)).results, []);
  console.log("PASS document search results resolve to real passages in the correct workspace");
  assert.deepEqual(await store.ingestDocument(input), store.getDocument(workspaceId, doc.id));
  assert.equal(store.listDocuments(workspaceId).length, 1);
  assert.equal(store.getDocument("other", doc.id), null);
  assert.deepEqual(store.getChunks("other", doc.id), []);
  assert.throws(() => store.listDocuments("storage.test"), /Invalid workspace/);
  assert.equal(store.getDocument(workspaceId, "constructor"), null);
  if (process.platform !== "win32") {
    for (const file of [dir, original, index, chunks]) assert.equal(fs.statSync(file).mode & 0o077, 0);
    fs.symlinkSync(dir, path.join(root, "linked"));
    assert.throws(() => store.listDocuments("linked"), /private storage/);
  }
  console.log("PASS · private files, workspace isolation, duplicate ingestion and keyword retrieval");

  fs.writeFileSync(chunks, "{");
  assert.throws(() => store.getChunks(workspaceId, doc.id), /Reindex/);
  const rebuilt = await store.reindexDocument(workspaceId, doc.id);
  assert.equal(rebuilt.id, doc.id);
  assert.equal(rebuilt.createdAt, doc.createdAt);
  assert.equal(rebuilt.metadata.sourceUrl, input.sourceUrl);
  assert.equal((await search("Friday"))[0].documentId, doc.id);
  fs.writeFileSync(original, "Open Saturday.");
  const changed = await store.reindexDocument(workspaceId, doc.id);
  assert.equal(changed.id, doc.id);
  assert.equal(changed.fileSizeBytes, Buffer.byteLength("Open Saturday."));
  assert.notEqual(changed.contentHash, doc.contentHash);
  assert.equal(store.listDocuments(workspaceId).length, 1);
  assert.deepEqual(await search("Friday"), []);
  assert.equal((await search("Saturday"))[0].documentId, doc.id);
  fs.unlinkSync(original);
  const failed = await store.reindexDocument(workspaceId, doc.id);
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.chunkCount, 0);
  assert.deepEqual(store.getChunks(workspaceId, doc.id), []);
  assert.deepEqual(await search("Saturday"), []);
  const replacement = { ...input, buffer: Buffer.from("Open Saturday.") };
  const recovered = await store.ingestDocument(replacement);
  assert.equal(recovered.id, doc.id);
  assert.equal(recovered.status, "INDEXED");
  assert.equal(recovered.errorMessage, undefined);
  const empty = await store.ingestDocument({ ...input, buffer: Buffer.from("   ") });
  assert.equal(empty.status, "FAILED");
  assert.equal(store.listDocuments(workspaceId, { status: "INDEXED" }).length, 1);
  assert.equal(store.deleteDocument(workspaceId, empty.id), true);
  console.log("PASS · in-place reindex, changed source, recovery and failed extraction");

  const baseline = fs.readFileSync(index, "utf8");
  fs.unlinkSync(index);
  await assert.rejects(store.ingestDocument(input), /index is missing/);
  assert.equal(fs.existsSync(index), false);
  for (const malformed of ["{", "[]", "null", JSON.stringify({ [doc.id]: { ...doc, workspaceId: "other" } })]) {
    fs.writeFileSync(index, malformed);
    await assert.rejects(store.ingestDocument(input), /Cannot read the Second Brain index/);
    assert.equal(fs.readFileSync(index, "utf8"), malformed);
  }
  fs.writeFileSync(index, baseline);
  const rename = fs.renameSync;
  const interrupt = target => {
    fs.renameSync = (from, to) => {
      if (path.resolve(to) === path.resolve(target)) throw new Error("Simulated write interruption");
      return rename(from, to);
    };
  };
  try {
    interrupt(index);
    await assert.rejects(store.ingestDocument(input), /Could not save/);
    assert.equal(fs.readFileSync(index, "utf8"), baseline);
    assert.deepEqual(fs.readdirSync(path.dirname(original)), [doc.id + ".md"]);
    const oldChunks = fs.readFileSync(chunks, "utf8");
    interrupt(chunks);
    await assert.rejects(store.reindexDocument(workspaceId, doc.id), /Could not save/);
    assert.equal(fs.readFileSync(chunks, "utf8"), oldChunks);
    assert.equal(store.getDocument(workspaceId, doc.id).status, "PROCESSING");
    assert.deepEqual(await search("Saturday"), []);
    assert.ok(!fs.readdirSync(dir, { recursive: true }).some(file => file.endsWith(".tmp")));
  } finally {
    fs.renameSync = rename;
  }
  assert.equal((await store.ingestDocument(replacement)).id, doc.id);
  assert.equal((await search("Saturday"))[0].documentId, doc.id);
  console.log("PASS · malformed indexes block writes and interrupted replacements recover in place");

  assert.equal(store.deleteDocument(workspaceId, doc.id), true);
  assert.equal(fs.existsSync(original), false);
  assert.equal(fs.existsSync(chunks), false);
  assert.deepEqual(store.listDocuments(workspaceId), []);
  assert.equal(store.deleteDocument(workspaceId, doc.id), false);
  assert.deepEqual(await search("Saturday"), []);
  console.log("PASS · deletion removes the original, chunks, search results and index entry");
} finally {
  process.chdir(previousDirectory);
  fs.rmSync(tmp, { recursive: true, force: true });
}
