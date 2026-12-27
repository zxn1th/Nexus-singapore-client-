// Offline checks for the Instagram connector: fetch is mocked, nothing reaches Instagram.
import assert from "node:assert/strict";
import { InstagramConnector } from "../lib/nexus/connectors/adapters/instagram/instagram.connector.ts";
import { toolRequiresApproval } from "../lib/nexus/connectors/approval-policy.ts";
import { filterConnectorToolKeysForRole } from "../lib/nexus/connectors/agent-tool-access.ts";

const TOKEN = "IGAA_test_token";
const ctx = { workspaceId: "w", userId: "u", connectionId: "c", credentials: { apiKey: TOKEN } };
const ig = new InstagramConnector();
const realFetch = globalThis.fetch;

function mockInstagram(routes) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const call = { method: init.method || "GET", path: u.pathname, params: Object.fromEntries(u.searchParams), headers: init.headers || {}, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body, url: String(url) };
    calls.push(call);
    const handler = routes.find((r) => r.match(call));
    const { status = 200, body = {} } = handler ? handler.reply(call) : { status: 404, body: { error: { message: `no mock for ${call.method} ${call.path}`, code: 100 } } };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return calls;
}
const route = (method, path, reply) => ({ match: (c) => c.method === method && c.path === path, reply });
const meRoute = route("GET", "/me", (c) => ({ body: { user_id: "1789", username: "nexus.ai.os", account_type: "BUSINESS", ...(c.params.fields?.includes("followers") ? { followers_count: 120 } : {}) } }));

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
  passed += 1;
  console.log(`ok - ${name}`);
}

await check("posting, replies, hiding and DMs always need approval; reading does not", async () => {
  const tools = Object.fromEntries(ig.listTools().map((t) => [t.key, t]));
  for (const key of ["instagram.publish_post", "instagram.reply_comment", "instagram.hide_comment", "instagram.send_message"]) {
    assert.equal(toolRequiresApproval(tools[key], {}), true, key);
  }
  for (const key of ["instagram.get_profile", "instagram.list_posts", "instagram.list_comments", "instagram.list_conversations"]) {
    assert.equal(toolRequiresApproval(tools[key], {}), false, key);
  }
  assert.ok(ig.listTools().every((t) => "account" in t.inputSchema.shape), "every tool can name the account");
});

await check("connect: returns @username, sends the token as a header, never in the URL", async () => {
  const calls = mockInstagram([meRoute]);
  const res = await ig.testConnection({ apiKey: TOKEN });
  assert.equal(res.success, true);
  assert.equal(res.accountIdentifier, "@nexus.ai.os");
  assert.equal(calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.ok(!calls[0].url.includes(TOKEN));
});

await check("connect: a personal (non-professional) account is refused with a clear message", async () => {
  mockInstagram([route("GET", "/me", () => ({ body: { user_id: "1", username: "me", account_type: "PERSONAL" } }))]);
  const res = await ig.testConnection({ apiKey: TOKEN });
  assert.equal(res.success, false);
  assert.match(res.error, /Business or Creator/);
});

await check("publish IMAGE: container, publish, then permalink", async () => {
  const calls = mockInstagram([
    meRoute,
    route("POST", "/1789/media", () => ({ body: { id: "cont1" } })),
    route("POST", "/1789/media_publish", () => ({ body: { id: "media9" } })),
    route("GET", "/media9", () => ({ body: { id: "media9", permalink: "https://www.instagram.com/p/abc/", timestamp: "2026-11-02T10:00:00+0000" } })),
  ]);
  const out = await ig.executeTool("instagram.publish_post", ctx, { type: "IMAGE", imageUrl: "https://cdn.example/a.jpg", caption: "Hello #nexus" });
  assert.equal(out.success, true);
  assert.equal(out.data.status, "PUBLISHED");
  assert.equal(out.data.permalink, "https://www.instagram.com/p/abc/");
  const create = calls.find((c) => c.path === "/1789/media");
  assert.equal(create.params.image_url, "https://cdn.example/a.jpg");
  assert.equal(create.params.caption, "Hello #nexus");
  assert.equal(calls.find((c) => c.path === "/1789/media_publish").params.creation_id, "cont1");
});

await check("publish REEL: waits for processing before publishing", async () => {
  let polls = 0;
  const calls = mockInstagram([
    meRoute,
    route("POST", "/1789/media", () => ({ body: { id: "reel1" } })),
    route("GET", "/reel1", () => ({ body: { status_code: ++polls >= 2 ? "FINISHED" : "IN_PROGRESS" } })),
    route("POST", "/1789/media_publish", () => ({ body: { id: "media10" } })),
    route("GET", "/media10", () => ({ body: { id: "media10", permalink: "https://www.instagram.com/reel/x/" } })),
  ]);
  const start = Date.now();
  const out = await ig.executeTool("instagram.publish_post", ctx, { type: "REEL", videoUrl: "https://cdn.example/v.mp4", caption: "Reel" });
  assert.equal(out.success, true, out.error?.message);
  assert.equal(polls, 2);
  assert.ok(Date.now() - start >= 4000, "waited between polls");
  assert.equal(calls.find((c) => c.path === "/1789/media").params.media_type, "REELS");
});

await check("publish CAROUSEL: child containers then a carousel container", async () => {
  let n = 0;
  const calls = mockInstagram([
    meRoute,
    route("POST", "/1789/media", (c) => ({ body: { id: c.params.media_type === "CAROUSEL" ? "carousel" : `child${++n}` } })),
    route("POST", "/1789/media_publish", () => ({ body: { id: "media11" } })),
    route("GET", "/media11", () => ({ body: { id: "media11" } })),
  ]);
  const out = await ig.executeTool("instagram.publish_post", ctx, {
    type: "CAROUSEL",
    caption: "Two",
    carouselItems: [{ imageUrl: "https://cdn.example/1.jpg" }, { imageUrl: "https://cdn.example/2.jpg" }],
  });
  assert.equal(out.success, true, out.error?.message);
  const parent = calls.find((c) => c.params.media_type === "CAROUSEL");
  assert.equal(parent.params.children, "child1,child2");
  assert.equal(calls.filter((c) => c.params.is_carousel_item === "true").length, 2);
});

await check("publish: missing media is rejected before anything is created", async () => {
  const calls = mockInstagram([meRoute]);
  const out = await ig.executeTool("instagram.publish_post", ctx, { type: "IMAGE", caption: "no photo" });
  assert.equal(out.success, false);
  assert.match(out.error.message, /needs imageUrl/);
  assert.ok(!calls.some((c) => c.path.endsWith("/media")));
});

await check("comments: latest posts' comments with replies; reply posts to the comment", async () => {
  const calls = mockInstagram([
    meRoute,
    route("GET", "/me/media", () => ({ body: { data: [{ id: "p1" }, { id: "p2" }] } })),
    route("GET", "/p1/comments", () => ({ body: { data: [{ id: "cm1", text: "Price?", username: "amy" }] } })),
    route("GET", "/p2/comments", () => ({ body: { data: [] } })),
    route("POST", "/cm1/replies", () => ({ body: { id: "r1" } })),
  ]);
  const list = await ig.executeTool("instagram.list_comments", ctx, { recentPosts: 2 });
  assert.equal(list.data.posts[0].comments[0].text, "Price?");
  assert.equal(list.data.isUntrustedExternalData, true);
  const reply = await ig.executeTool("instagram.reply_comment", ctx, { commentId: "cm1", message: "It's S$29/month!" });
  assert.equal(reply.data.status, "REPLIED");
  assert.equal(calls.find((c) => c.path === "/cm1/replies").params.message, "It's S$29/month!");
});

await check("DMs: conversations with message details; send uses the account id and recipient", async () => {
  const calls = mockInstagram([
    meRoute,
    route("GET", "/me/conversations", (c) => ({ body: { data: [{ id: "conv1", updated_time: "2026-11-02T09:00:00+0000" }], _platform: c.params.platform } })),
    route("GET", "/conv1", () => ({ body: { messages: { data: [{ id: "m1" }, { id: "m2" }] } } })),
    route("GET", "/m1", () => ({ body: { id: "m1", message: "Hi, do you ship to KL?", from: { id: "igsid42", username: "bob" } } })),
    route("GET", "/m2", () => ({ body: { id: "m2", message: "Thanks" } })),
    route("POST", "/1789/messages", () => ({ body: { recipient_id: "igsid42", message_id: "mid.1" } })),
  ]);
  const list = await ig.executeTool("instagram.list_conversations", ctx, { conversations: 1, messagesPerConversation: 2 });
  assert.equal(calls.find((c) => c.path === "/me/conversations").params.platform, "instagram");
  assert.equal(list.data.conversations[0].messages[0].from.id, "igsid42");
  const sent = await ig.executeTool("instagram.send_message", ctx, { recipientId: "igsid42", message: "Yes, we do!" });
  assert.equal(sent.data.status, "SENT");
  assert.deepEqual(calls.find((c) => c.path === "/1789/messages").body, { recipient: { id: "igsid42" }, message: { text: "Yes, we do!" } });
});

await check("Instagram errors come back as clear failures, not successes", async () => {
  mockInstagram([
    meRoute,
    route("POST", "/1789/messages", () => ({ status: 400, body: { error: { message: "This message is sent outside of allowed window.", code: 10 } } })),
  ]);
  const out = await ig.executeTool("instagram.send_message", ctx, { recipientId: "x", message: "late" });
  assert.equal(out.success, false);
  assert.match(out.error.message, /outside of allowed window/);
});

await check("token refresh: new token when Instagram refreshes; keeps a too-new token that still works; fails when it no longer works", async () => {
  mockInstagram([route("GET", "/refresh_access_token", () => ({ body: { access_token: "IGAA_new", expires_in: 5184000 } }))]);
  const fresh = await ig.refreshCredentials({ apiKey: TOKEN });
  assert.equal(fresh.accessToken, "IGAA_new");
  assert.equal(fresh.expiresIn, 7 * 24 * 60 * 60);

  mockInstagram([route("GET", "/refresh_access_token", () => ({ status: 400, body: { error: { message: "too new" } } })), meRoute]);
  const kept = await ig.refreshCredentials({ apiKey: TOKEN });
  assert.equal(kept.accessToken, TOKEN);
  assert.equal(kept.expiresIn, 24 * 60 * 60);

  mockInstagram([route("GET", "/refresh_access_token", () => ({ status: 400, body: { error: { message: "bad" } } })), route("GET", "/me", () => ({ status: 401, body: { error: { message: "Invalid OAuth access token", code: 190 } } }))]);
  await assert.rejects(ig.refreshCredentials({ apiKey: TOKEN }), /expired or invalid/);
});

await check("refreshed token (accessToken) wins over the originally pasted apiKey", async () => {
  const calls = mockInstagram([meRoute]);
  await ig.executeTool("instagram.get_profile", { ...ctx, credentials: { apiKey: "old", accessToken: "IGAA_new" } }, {});
  assert.equal(calls[0].headers.Authorization, "Bearer IGAA_new");
});

await check("tool access: Instagram Manager and social agents get Instagram tools; others do not", async () => {
  const keys = ["instagram.publish_post", "instagram.list_comments"];
  assert.deepEqual(filterConnectorToolKeysForRole("instagram_manager", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("social_media", keys), keys);
  assert.deepEqual(filterConnectorToolKeysForRole("finance", keys), []);
  assert.deepEqual(filterConnectorToolKeysForRole("travel_planning", keys), []);
});

const UNIFIED = "EAAtestUnifiedSystemUserToken";
const uctx = { ...ctx, credentials: { apiKey: UNIFIED } };
const assigned = route("GET", "/v26.0/me/assigned_instagram_accounts", () => ({
  body: { data: [{ id: "1781", username: "karthik.personal" }, { id: "1782", username: "nexusaios_" }] },
}));

await check("unified login: graph.facebook.com, lists every assigned account, never refreshes", async () => {
  const calls = mockInstagram([assigned]);
  const res = await ig.testConnection({ apiKey: UNIFIED });
  assert.equal(res.success, true);
  assert.equal(res.accountIdentifier, "@karthik.personal, @nexusaios_");
  assert.equal(new URL(calls[0].url).host, "graph.facebook.com");
  assert.ok(!calls[0].url.includes(UNIFIED));
  const refreshed = await ig.refreshCredentials({ apiKey: UNIFIED });
  assert.equal(refreshed.accessToken, UNIFIED);
  assert.ok(!calls.some((c) => c.path.includes("refresh_access_token")));
});

await check("unified login: publishes and lists on the chosen account id", async () => {
  const calls = mockInstagram([
    assigned,
    route("POST", "/v26.0/1782/media", () => ({ body: { id: "cont7" } })),
    route("POST", "/v26.0/1782/media_publish", () => ({ body: { id: "m7" } })),
    route("GET", "/v26.0/m7", () => ({ body: { id: "m7", permalink: "https://www.instagram.com/p/n/" } })),
    route("GET", "/v26.0/1781/media", () => ({ body: { data: [{ id: "p9", caption: "hi" }] } })),
  ]);
  const pub = await ig.executeTool("instagram.publish_post", uctx, { account: "nexusaios_", type: "IMAGE", imageUrl: "https://cdn.example/a.jpg", caption: "Launch" });
  assert.equal(pub.success, true, pub.error?.message);
  assert.equal(pub.data.permalink, "https://www.instagram.com/p/n/");
  const posts = await ig.executeTool("instagram.list_posts", uctx, { account: "@karthik.personal" });
  assert.equal(posts.data.posts[0].id, "p9");
  assert.ok(calls.every((c) => new URL(c.url).host === "graph.facebook.com"));
});

await check("unified login: several accounts and no account named -> asks which one", async () => {
  mockInstagram([assigned]);
  const out = await ig.executeTool("instagram.list_posts", uctx, {});
  assert.equal(out.success, false);
  assert.match(out.error.message, /several Instagram accounts \(@karthik.personal, @nexusaios_\)/);
  const wrong = await ig.executeTool("instagram.list_posts", uctx, { account: "someoneelse" });
  assert.match(wrong.error.message, /No single Instagram account matches/);
});

await check("unified login: an account the token can no longer read is skipped, the others keep working", async () => {
  const sctx = { ...ctx, credentials: { apiKey: UNIFIED, accountIds: ["17841400000000001", "17841400000000002"] } };
  mockInstagram([
    route("GET", "/v26.0/17841400000000001", () => ({ body: { id: "17841400000000001", username: "karthik.personal" } })),
    route("GET", "/v26.0/17841400000000002", () => ({ status: 400, body: { error: { message: "Unsupported get request. Object with ID '17841400000000002' does not exist, cannot be loaded due to missing permissions", code: 100 } } })),
    route("GET", "/v26.0/17841400000000001/media", () => ({ body: { data: [{ id: "p1", caption: "still fine" }] } })),
  ]);
  const posts = await ig.executeTool("instagram.list_posts", sctx, { account: "karthik.personal" });
  assert.equal(posts.success, true, posts.error?.message);
  assert.equal(posts.data.posts[0].id, "p1");
  const gone = await ig.executeTool("instagram.list_posts", sctx, { account: "nexusaios_" });
  assert.equal(gone.success, false);
  assert.match(gone.error.message, /No single Instagram account matches "nexusaios_"/);
});

await check("unified login: a token with no assigned account is refused at connect", async () => {
  mockInstagram([route("GET", "/v26.0/me/assigned_instagram_accounts", () => ({ body: { data: [] } }))]);
  const res = await ig.testConnection({ apiKey: UNIFIED });
  assert.equal(res.success, false);
  assert.match(res.error, /does not list any Instagram account/);
});

await check("system-user token with account id: 'token|id' finds the account and never sends the id as the token", async () => {
  const calls = mockInstagram([
    route("GET", "/v26.0/17841480241549850", () => ({ body: { id: "17841480241549850", username: "nexusaios_" } })),
    route("GET", "/v26.0/17841480241549850/media", () => ({ body: { data: [{ id: "p1" }] } })),
  ]);
  const cred = { apiKey: `${UNIFIED}|17841480241549850` };
  const res = await ig.testConnection(cred);
  assert.equal(res.success, true, res.error);
  assert.equal(res.accountIdentifier, "@nexusaios_");
  assert.equal(calls[0].headers.Authorization, `Bearer ${UNIFIED}`);
  const posts = await ig.executeTool("instagram.list_posts", { ...ctx, credentials: cred }, {});
  assert.equal(posts.data.posts[0].id, "p1");
  const refreshed = await ig.refreshCredentials(cred);
  assert.equal(refreshed.accessToken, UNIFIED, "refresh keeps only the token");
  const afterRefresh = await ig.executeTool("instagram.list_posts", { ...ctx, credentials: { ...cred, accessToken: refreshed.accessToken } }, {});
  assert.equal(afterRefresh.success, true, "account id still known after refresh");
});

const DM_A = "IGAAdmTokenForNexusaios";
const DM_B = "IGAAdmTokenForPersonal";
const dmCred = { apiKey: `${UNIFIED}|17841482|17841481|${DM_A}|${DM_B}` };
const dmRoutes = () => [
  route("GET", "/v26.0/17841482", () => ({ body: { id: "17841482", username: "nexusaios_" } })),
  route("GET", "/v26.0/17841481", () => ({ body: { id: "17841481", username: "karthik.personal" } })),
  route("GET", "/me", (c) => ({ body: c.headers.Authorization === `Bearer ${DM_A}` ? { user_id: "17841482", username: "nexusaios_" } : { user_id: "17841481", username: "karthik.personal" } })),
];

await check("unified + Instagram-login DM tokens: DMs use the matching account's token on graph.instagram.com", async () => {
  const calls = mockInstagram([
    ...dmRoutes(),
    route("GET", "/me/conversations", () => ({ body: { data: [{ id: "conv1" }] } })),
    route("GET", "/conv1", () => ({ body: { messages: { data: [{ id: "m1" }] } } })),
    route("GET", "/m1", () => ({ body: { id: "m1", message: "Hi", from: { id: "igsid7" } } })),
    route("POST", "/17841482/messages", () => ({ body: { message_id: "mid.9" } })),
  ]);
  const list = await ig.executeTool("instagram.list_conversations", { ...ctx, credentials: dmCred }, { account: "nexusaios_" });
  assert.equal(list.success, true, list.error?.message);
  const convoCall = calls.find((c) => c.path === "/me/conversations");
  assert.equal(new URL(convoCall.url).host, "graph.instagram.com");
  assert.equal(convoCall.headers.Authorization, `Bearer ${DM_A}`);
  const sent = await ig.executeTool("instagram.send_message", { ...ctx, credentials: dmCred }, { account: "nexusaios_", recipientId: "igsid7", message: "Thanks!" });
  assert.equal(sent.success, true, sent.error?.message);
  assert.equal(calls.find((c) => c.path === "/17841482/messages").headers.Authorization, `Bearer ${DM_A}`);
  assert.ok(!calls.some((c) => c.url.includes("IGAA") || c.url.includes(UNIFIED)), "tokens never in URLs");
});

await check("unified + DM tokens: posting still uses the system-user token; connect says which accounts have DMs", async () => {
  const calls = mockInstagram([...dmRoutes(), route("GET", "/v26.0/17841482/media", () => ({ body: { data: [] } }))]);
  await ig.executeTool("instagram.list_posts", { ...ctx, credentials: dmCred }, { account: "nexusaios_" });
  assert.equal(calls.find((c) => c.path === "/v26.0/17841482/media").headers.Authorization, `Bearer ${UNIFIED}`);
  const res = await ig.testConnection(dmCred);
  assert.equal(res.success, true);
  assert.equal(res.accountIdentifier, "@nexusaios_, @karthik.personal", "account list unchanged by DM tokens");
  assert.match(res.message, /DMs ready for @nexusaios_, @karthik\.personal/);
});

await check("unified without a DM token: DMs fail with how to fix it, not a Meta permission error", async () => {
  mockInstagram([route("GET", "/v26.0/17841482", () => ({ body: { id: "17841482", username: "nexusaios_" } }))]);
  const out = await ig.executeTool("instagram.list_conversations", { ...ctx, credentials: { apiKey: `${UNIFIED}|17841482` } }, {});
  assert.equal(out.success, false);
  assert.equal(out.error.code, "INSTAGRAM_DM_TOKEN_MISSING");
  assert.match(out.error.message, /Instagram-login token/);
});

await check("unified + DM tokens refresh: DM tokens refreshed and stored; a dead one is kept, posting unaffected", async () => {
  mockInstagram([
    ...dmRoutes(),
    route("GET", "/refresh_access_token", (c) =>
      c.headers.Authorization === `Bearer ${DM_A}` ? { body: { access_token: "IGAAnewTokenA", expires_in: 5184000 } } : { status: 400, body: { error: { message: "bad", code: 190 } } }
    ),
  ]);
  const r = await ig.refreshCredentials(dmCred);
  assert.equal(r.accessToken, UNIFIED);
  assert.deepEqual(r.extraCredentials, { messagingTokens: ["IGAAnewTokenA", DM_B] });
  assert.equal(r.expiresIn, 24 * 60 * 60, "retries the failed one tomorrow");
  const calls = mockInstagram([...dmRoutes(), route("GET", "/me/conversations", () => ({ body: { data: [] } }))]);
  await ig.executeTool("instagram.list_conversations", { ...ctx, credentials: { ...dmCred, accessToken: r.accessToken, ...r.extraCredentials } }, { account: "karthik.personal" });
  assert.ok(calls.some((c) => c.headers.Authorization === "Bearer IGAAnewTokenA"), "stored refreshed token is used");
});

const media = await import("../lib/nexus/media/temp-upload.ts");
const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");
const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-ig-"));
const jpegPath = path.join(tmpRoot, "launch.jpg");
await fs.writeFile(jpegPath, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]));
const pngPath = path.join(tmpRoot, "logo.png");
await fs.writeFile(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]));
const fakeJpg = path.join(tmpRoot, "secrets.jpg");
await fs.writeFile(fakeJpg, "API_KEY=not-a-photo-at-all");

await check("upload: only real JPEG/MP4 files inside the allowed folders", async () => {
  const ok1 = await media.inspectLocalMedia(jpegPath, [tmpRoot]);
  assert.equal(ok1.contentType, "image/jpeg");
  await assert.rejects(media.inspectLocalMedia(pngPath, [tmpRoot]), /Only JPEG photos/);
  await assert.rejects(media.inspectLocalMedia(fakeJpg, [tmpRoot]), /Only JPEG photos/, "renamed text file is refused");
  await assert.rejects(media.inspectLocalMedia(jpegPath, [path.join(os.tmpdir(), "elsewhere")]), /only files in your/);
  await assert.rejects(media.inspectLocalMedia(path.join(tmpRoot, "missing.jpg"), [tmpRoot]), /File not found/);
});

await check("upload: asks the license server for a link, PUTs the file, returns the public URL", async () => {
  process.env.NEXUS_DEVICE_ID = "device-test-0000000001";
  process.env.NEXUS_LICENSE_KEY = "NEXUS-TEST-KEY";
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, body: init.body });
    if (String(url).endsWith("/api/media/upload-url")) {
      return new Response(JSON.stringify({ ok: true, uploadUrl: "https://sb.example/upload/sign/ig-media/abc/1.jpg?token=t", path: "abc/1.jpg", publicUrl: "https://sb.example/storage/v1/object/public/ig-media/abc/1.jpg" }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  try {
    const up = await media.uploadLocalMedia(jpegPath, [tmpRoot]);
    assert.equal(up.publicUrl, "https://sb.example/storage/v1/object/public/ig-media/abc/1.jpg");
    const req = JSON.parse(calls[0].body);
    assert.deepEqual(
      { deviceId: req.deviceId, key: req.key, contentType: req.contentType, size: req.size },
      { deviceId: "device-test-0000000001", key: "NEXUS-TEST-KEY", contentType: "image/jpeg", size: 104 }
    );
    assert.equal(calls[1].method, "PUT");
    assert.equal(media.tempUploadPath(up.publicUrl), "abc/1.jpg");
    assert.equal(media.tempUploadPath("https://cdn.example/other.jpg"), null);
    await media.deleteTempUploads([up.publicUrl, "https://cdn.example/other.jpg"]);
    const del = calls.filter((c) => c.url.endsWith("/api/media/delete"));
    assert.equal(del.length, 1, "only NEXUS temp uploads are deleted");
    assert.equal(JSON.parse(del[0].body).path, "abc/1.jpg");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.NEXUS_DEVICE_ID;
    delete process.env.NEXUS_LICENSE_KEY;
  }
});

await check("upload: outside the desktop app there is no device id, so it refuses clearly", async () => {
  await assert.rejects(media.uploadLocalMedia(jpegPath, [tmpRoot]), /only available in the NEXUS desktop app/);
});

await check("trial reel from a link: trial_params with graduation strategy, not shared to feed", async () => {
  const calls = mockInstagram([
    assigned,
    route("POST", "/v26.0/1782/media", () => ({ body: { id: "t1" } })),
    route("GET", "/v26.0/t1", () => ({ body: { status_code: "FINISHED" } })),
    route("POST", "/v26.0/1782/media_publish", () => ({ body: { id: "m8" } })),
    route("GET", "/v26.0/m8", () => ({ body: { id: "m8" } })),
  ]);
  const out = await ig.executeTool("instagram.publish_post", uctx, { account: "nexusaios_", type: "REEL", videoUrl: "https://cdn.example/v.mp4", caption: "Trial", trial: true });
  assert.equal(out.success, true, out.error?.message);
  assert.equal(out.data.trial, true);
  const create = calls.find((c) => c.path === "/v26.0/1782/media");
  assert.equal(create.params.trial_params, JSON.stringify({ graduation_strategy: "SS_PERFORMANCE" }));
  assert.equal(create.params.share_to_feed, undefined);
});

await check("reel from a local file with a unified token: resumable upload straight to Meta, no temporary hosting", async () => {
  process.env.NEXUS_MEDIA_TEST_ROOT = tmpRoot;
  const videoPath = path.join(tmpRoot, "reel1.mp4");
  await fs.writeFile(videoPath, Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(200)]));
  const calls = mockInstagram([
    assigned,
    route("POST", "/v26.0/1782/media", () => ({ body: { id: "r9", uri: "https://rupload.facebook.com/ig-api-upload/v26.0/r9" } })),
    route("POST", "/ig-api-upload/v26.0/r9", () => ({ body: { success: true, message: "Upload successful." } })),
    route("GET", "/v26.0/r9", () => ({ body: { status_code: "FINISHED" } })),
    route("POST", "/v26.0/1782/media_publish", () => ({ body: { id: "m9" } })),
    route("GET", "/v26.0/m9", () => ({ body: { id: "m9", permalink: "https://www.instagram.com/reel/abc/" } })),
  ]);
  try {
    const out = await ig.executeTool("instagram.publish_post", uctx, { account: "nexusaios_", type: "REEL", videoFilePath: videoPath, caption: "From disk", trial: true, trialGraduation: "MANUAL" });
    assert.equal(out.success, true, out.error?.message);
    assert.equal(out.data.permalink, "https://www.instagram.com/reel/abc/");
    const create = calls.find((c) => c.path === "/v26.0/1782/media");
    assert.equal(create.params.upload_type, "resumable");
    assert.equal(create.params.trial_params, JSON.stringify({ graduation_strategy: "MANUAL" }));
    const up = calls.find((c) => new URL(c.url).host === "rupload.facebook.com");
    assert.equal(up.headers.Authorization, `OAuth ${UNIFIED}`);
    assert.equal(up.headers.file_size, "212");
    assert.equal(up.headers.offset, "0");
    assert.ok(!calls.some((c) => c.url.includes("/api/media/")), "no temporary hosting used");
  } finally {
    delete process.env.NEXUS_MEDIA_TEST_ROOT;
  }
});

await check("Connect Instagram: the browser is sent to nexusaios.space with this PC's callback and the app's own state", async () => {
  assert.equal(ig.authType, "OAUTH2");
  const url = new URL(await ig.getAuthorizationUrl({ state: "stateABC_123", redirectUri: "http://localhost:4123/api/connectors/oauth/callback/instagram" }));
  assert.equal(url.origin + url.pathname, "https://nexusaios.space/api/oauth/start");
  assert.equal(url.searchParams.get("provider"), "instagram");
  assert.equal(url.searchParams.get("state"), "stateABC_123");
  assert.equal(url.searchParams.get("return"), "http://localhost:4123/api/connectors/oauth/callback/instagram");
});

await check("Connect Instagram: the one-time code is traded for the token, which is stored with the account and renewed weekly", async () => {
  const calls = mockInstagram([
    {
      match: (c) => c.method === "POST" && c.url === "https://nexusaios.space/api/oauth/exchange",
      reply: (c) => (c.body.code === "0123456789abcdef0123456789abcdef"
        ? { body: { ok: true, provider: "instagram", accessToken: "IGAAfromLogin", userId: "17841400000000001", username: "my.shop", accountType: "BUSINESS", expiresIn: 5183944, permissions: ["instagram_business_basic"] } }
        : { status: 400, body: { ok: false, error: "invalid_code", message: "This sign-in code was already used or has expired. Connect Instagram again." } }),
    },
  ]);
  const result = await ig.handleOAuthCallback({ code: "0123456789abcdef0123456789abcdef", redirectUri: "http://localhost:4123/api/connectors/oauth/callback/instagram" });
  assert.equal(result.accessToken, "IGAAfromLogin");
  assert.equal(result.accountIdentifier, "@my.shop");
  assert.equal(result.metadata.igUserId, "17841400000000001");
  assert.equal(result.expiresIn, 7 * 24 * 60 * 60, "checked and renewed weekly, not left for 60 days");
  assert.deepEqual(result.scopes, ["instagram_business_basic"]);
  assert.ok(!calls[0].url.includes("IGAAfromLogin"));
  await assert.rejects(
    () => ig.handleOAuthCallback({ code: "used", redirectUri: "http://localhost:4123/api/connectors/oauth/callback/instagram" }),
    /already used or has expired/
  );
});

await check("Connect Instagram (Unified login): the business token comes with its accounts, which are stored next to it and re-checked monthly", async () => {
  mockInstagram([
    {
      match: (c) => c.method === "POST" && c.url === "https://nexusaios.space/api/oauth/exchange",
      reply: () => ({ body: { ok: true, provider: "instagram", accessToken: "EAAfromUnifiedLogin", userId: "17841400000000001", username: "my.shop", accounts: [{ id: "17841400000000001", username: "my.shop" }, { id: "17841400000000002", username: "second.brand" }], expiresIn: null, permissions: [] } }),
    },
  ]);
  const result = await ig.handleOAuthCallback({ code: "0123456789abcdef0123456789abcdef", redirectUri: "http://localhost:4123/api/connectors/oauth/callback/instagram" });
  assert.equal(result.accessToken, "EAAfromUnifiedLogin");
  assert.equal(result.accountIdentifier, "@my.shop, @second.brand");
  assert.deepEqual(result.extraCredentials, { accountIds: ["17841400000000001", "17841400000000002"] });
  assert.equal(result.expiresIn, 30 * 24 * 60 * 60);
  assert.equal(result.scopes, undefined);
  // The stored credentials resolve both accounts without asking Meta to list them.
  const calls = mockInstagram([route("GET", "/v26.0/17841400000000001", () => ({ body: { id: "17841400000000001", username: "my.shop" } })), route("GET", "/v26.0/17841400000000002", () => ({ body: { id: "17841400000000002", username: "second.brand" } }))]);
  const test = await ig.testConnection({ accessToken: "EAAfromUnifiedLogin", accountIds: ["17841400000000001", "17841400000000002"] });
  assert.equal(test.success, true, test.error);
  assert.equal(test.accountIdentifier, "@my.shop, @second.brand");
  assert.ok(calls.every((c) => !c.path.includes("assigned_instagram_accounts")), "ids from the connection are used directly");
});

await fs.rm(tmpRoot, { recursive: true, force: true });
console.log(`\n${passed} checks passed`);
