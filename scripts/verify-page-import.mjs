import assert from "node:assert/strict";
import { importPage } from "../lib/nexus/second-brain/import-page.ts";

const url = "https://example.com/article";
const page = (body, mime = "text/html") => async (address, options) => {
  assert.equal(address, url);
  assert.equal(options.credentials, "omit");
  return new Response(body, { headers: { "content-type": mime } });
};
const text = await importPage(url, page("<h1>Weekly notes</h1><script>doNotIndex()</script><p>Launch is Friday</p>"));
assert.match(text, /Weekly notes/);
assert.match(text, /Launch is Friday/);
assert.doesNotMatch(text, /doNotIndex/);
assert.equal(await importPage(url, page("Private fixture", "text/plain")), "Private fixture");
await assert.rejects(importPage(url, page("<script>void 0</script>")), { statusCode: 422 });
await assert.rejects(importPage(url, page("abc", "image/png")), { statusCode: 422 });
await assert.rejects(importPage(url, page("a".repeat(2 * 1024 * 1024 + 1))), { statusCode: 413 });
await assert.rejects(importPage(url + "?private=1"), { statusCode: 400 });
await assert.rejects(importPage("http://localhost/"), { statusCode: 400 });
console.log("PASS · Public page text extraction, empty pages, media type, byte limit and URL restrictions");
