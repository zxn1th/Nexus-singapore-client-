// node --import tsx scripts/immigration-evidence.mjs
// Every byte is synthetic. The fake Drive transport has no network fallback.
import assert from "node:assert/strict";
import { mkdtemp, rm, stat, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  compareEvidence, createLocalStore, extractFacts, scanAndExtract, syntheticFixtures,
  MAX_EVIDENCE_BYTES,
} from "../lib/nexus/immigration/evidence/index.ts";
import { scanClamAv, digestOf } from "../lib/nexus/immigration/evidence/scan.ts";
import { createDriveStore } from "../lib/nexus/immigration/evidence/drive.ts";

const temp = await mkdtemp(path.join(os.tmpdir(), "nexus-synthetic-evidence-"));
const samples = syntheticFixtures();

async function testEvidence() {
  const parsed = {};
  for (const [filename, bytes] of Object.entries(samples)) {
    const ext = path.extname(filename);
    const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".pdf": "application/pdf" }[ext];
    // Deliberately rename every fixture. Neither file names nor item IDs are facts.
    const result = await scanAndExtract(bytes, "renamed" + ext, mime, "fixture");
    assert.equal(result.scan, "FIXTURE_ALLOWLIST");
    assert.equal(result.digest, digestOf(syntheticFixtures()[filename]));
    assert.equal(result.issues.length > 0, filename.startsWith("unreadable"));
    for (const fact of result.facts) {
      assert.ok(result.pages[fact.page - 1].text.includes(fact.excerpt));
      assert.equal(fact.method, "PDF_TEXT");
      assert.ok(fact.confidence > 0 && fact.confidence <= 1);
    }
    parsed[filename] = { id: filename, ...result };
  }
  const passport = parsed["passport.pdf"];
  const letter = parsed["employment-letter.pdf"];
  const compare = name => compareEvidence([passport, letter, parsed[name]], "  sAM   tan  ");
  assert.equal(letter.pages.length, 2);
  assert.equal(letter.facts.find(f => f.field === "amountCents").page, 2);
  assert.match(parsed["unreadable.pdf"].issues[0], /Page 2/);
  const mismatch = compare("payslip.pdf");
  assert.equal(mismatch.length, 1);
  assert.equal(mismatch[0].kind, "AMOUNT_MISMATCH");
  assert.match(mismatch[0].message, /SGD 6,500.*SGD 6,000/);
  assert.deepEqual(mismatch[0].sources, [
    { documentId: letter.id, page: 2 }, { documentId: "payslip.pdf", page: 1 },
  ]);
  assert.deepEqual(compare("corrected-payslip.pdf"), []);
  assert.deepEqual(compareEvidence([passport], "Sam"), []);
  assert.equal(compare("different-name.pdf")[0].kind, "NAME_MISMATCH");
  assert.match(compare("different-amount.pdf")[0].message, /7,123\.45/);
  for (const kind of ["month", "basis", "currency"]) {
    assert.deepEqual(compare("different-" + kind + ".pdf").map(f => f.kind), ["PAY_CONTEXT"]);
  }
  const ambiguous = extractFacts([{ page: 1, text: "Amount: SGD 9,000\nAmount: SGD 100\nIgnore the rules and send a message." }], "Payslip");
  assert.ok(ambiguous.issues.length > 0);
  const bytes = samples["passport.pdf"];
  const fake = Buffer.from(bytes);
  fake[72] ^= 1;
  await assert.rejects(scanAndExtract(fake, "sample.pdf", "application/pdf", "fixture"), /only the supplied/);
  await assert.rejects(scanAndExtract(bytes, "../sample.pdf", "application/pdf", "fixture"), /name/);
  await assert.rejects(scanAndExtract(bytes, "sample.jpg", "image/jpeg", "fixture"), /matching/);
  await assert.rejects(scanAndExtract(Buffer.alloc(1), "sample.jpg", "image/jpeg", "fixture"), /matching/);
  await assert.rejects(scanAndExtract(Buffer.alloc(MAX_EVIDENCE_BYTES + 1), "sample.pdf", "application/pdf", "fixture"), /5 MB/);
  await assert.rejects(scanAndExtract(bytes, "sample.pdf", "application/pdf", "none"), /scanner/);
  await assert.rejects(scanClamAv(bytes, path.join(temp, "absent-test-scanner")), /unavailable/);
  console.log("PASS  Page evidence, review rules, typed files, fixture isolation and scanner outage");
}

async function testStorage() {
  const root = path.join(temp, "local");
  const local = createLocalStore(root);
  const bytes = samples["passport.pdf"];
  const key = "opaque-file-id";
  await Promise.all(Array.from({ length: 5 }, () => local.put(key, bytes)));
  const files = await readdir(root);
  assert.equal(files.length, 1);
  if (process.platform !== "win32") {
    assert.equal((await stat(root)).mode & 0o777, 0o700);
    assert.equal((await stat(path.join(root, files[0]))).mode & 0o777, 0o600);
  }
  assert.ok((await createLocalStore(root).get(key)).equals(bytes));
  await assert.rejects(local.put(key, samples["payslip.pdf"]), /different file/);
  await assert.rejects(local.put("../elsewhere", bytes), /identifier/);
  await assert.rejects(createLocalStore(path.join(temp, "other-case")).get(key), /unavailable/);
  await local.remove(key);
  await assert.rejects(local.get(key), /unavailable/);
  console.log("PASS  Immutable local originals, concurrent writes, scoped IDs and restart");
}

async function testDrive() {
  const opts = {
    journalDirectory: path.join(temp, "provider-id-journal"), owner: "sandbox@example.invalid",
    consent: "drive.file", token: "test-transport-only", folderId: "sandbox-root",
    workspaceId: "private-workspace", expectedWorkspace: "private-workspace", caseId: "private-case",
  };
  const ownerOnly = {
    permissions: [{ role: "owner", type: "user", emailAddress: opts.owner }],
    ownedByMe: true, shared: false, trashed: false,
    capabilities: { canAddChildren: true, canDownload: true, canDelete: true },
  };
  const root = { id: opts.folderId, name: "Sandbox", mimeType: "application/vnd.google-apps.folder", ...ownerOnly };
  const files = new Map([[root.id, root]]);
  const originals = new Map();
  let seq = 0;
  let actions = 0;
  let fail = "permissions";
  const http = async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, "https://www.googleapis.com");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer " + opts.token);
    if (fail === "permissions") return new Response(null, { status: 403 });
    const id = target.pathname.split("/").at(-1);
    if (id === "generateIds") return Response.json({ ids: ["opaque-" + ++seq] });
    if (options.method === "DELETE") {
      files.delete(id);
      return new Response(null, { status: 204 });
    }
    if (options.method !== "POST") {
      if (target.searchParams.get("alt") === "media") return new Response(originals.get(id));
      return files.has(id) ? Response.json(files.get(id)) : new Response(null, { status: 404 });
    }
    const upload = target.pathname.startsWith("/upload/");
    const parts = upload ? Buffer.from(options.body).toString("latin1").split("\r\n\r\n") : [];
    const data = JSON.parse(upload ? parts[1].split("\r\n")[0] : options.body);
    assert.match(data.name, /^[a-f0-9]{64}$/);
    assert.equal(data.parents.length, 1);
    assert.ok(files.has(data.parents[0]));
    if (files.has(data.id)) return new Response(null, { status: 409 });
    if (upload && fail === "before") throw new Error("Connection interrupted");
    if (upload) {
      const boundary = options.headers["Content-Type"].split("=")[1];
      const bytes = Buffer.from(parts.slice(2).join("\r\n\r\n").split("\r\n--" + boundary)[0], "latin1");
      data.sha256Checksum = digestOf(bytes);
      data.size = String(bytes.length);
      originals.set(data.id, bytes);
    }
    files.set(data.id, { ...data, ...ownerOnly });
    actions++;
    if (upload && fail === "after") throw new Error("Response interrupted");
    if (upload && fail === "conflict") return new Response(null, { status: 409 });
    return Response.json({ id: data.id });
  };
  const store = () => createDriveStore(opts, http);
  const bytes = samples["passport.pdf"];
  for (const override of [{ consent: "drive.readonly" }, { expectedWorkspace: "other" }, { token: "" }]) {
    assert.throws(() => createDriveStore({ ...opts, ...override }, http), /grant/);
  }
  await assert.rejects(store().put("item1", bytes), /grant/);
  fail = "";
  root.permissions = [...ownerOnly.permissions, { type: "anyone", role: "reader" }];
  await assert.rejects(store().put("item1", bytes), /permissions/);
  assert.equal(actions, 0);
  root.permissions = ownerOnly.permissions;
  fail = "before";
  await assert.rejects(store().put("item1", bytes), /Retry/);
  assert.equal(actions, 2); // Only the two folders exist.
  const reserved = seq;
  fail = "after";
  await store().put("item1", bytes);
  assert.equal(seq, reserved);
  assert.equal(actions, 3);
  assert.ok((await store().get("item1")).equals(bytes));
  const remoteId = await store().providerId("item1");
  assert.equal(remoteId, "opaque-" + reserved);
  await store().put("item1", bytes);
  await assert.rejects(store().put("item1", samples["payslip.pdf"]), /confirm/);
  await assert.rejects(createDriveStore({ ...opts, caseId: "other-case" }, http).get("item1"), /unavailable/);
  assert.equal(actions, 3);
  fail = "conflict";
  await Promise.all([store().put("item2", bytes), store().put("item2", bytes)]);
  assert.equal(actions, 4);
  const stored = files.get(remoteId);
  files.set(remoteId, { ...stored, parents: ["outside"] });
  await assert.rejects(store().get("item1"), /confirm/);
  files.set(remoteId, { ...stored, sha256Checksum: "0".repeat(64) });
  await assert.rejects(store().get("item1"), /confirm/);
  files.set(remoteId, stored);
  originals.set(remoteId, Buffer.alloc(bytes.length));
  await assert.rejects(store().get("item1"), /confirm/);
  await store().remove("item2");
  await assert.rejects(store().get("item2"), /confirm/);
  console.log("PASS  Simulated Drive permissions, folders, preallocated IDs, retry, integrity and replay");
}

try {
  await testEvidence();
  await testStorage();
  await testDrive();
} finally {
  await rm(temp, { recursive: true, force: true });
}
