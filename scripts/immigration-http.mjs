import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startDemo } from "./lib/synthetic-demo.mjs";
import { syntheticFixtures } from "../lib/nexus/immigration/evidence/fixtures.ts";

const env = await startDemo();
const { origin } = env,
  base = "/api/workspaces/demo-consultancy/immigration";
const fixtures = syntheticFixtures();
const get = (path, cookie) =>
  fetch(origin + path, {
    redirect: "manual",
    headers: cookie ? { cookie } : {},
  });
const post = (path, cookie, data, from = origin) =>
  fetch(origin + path, {
    method: "POST",
    redirect: "manual",
    headers: { cookie, origin: from, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
const check = async (res, status = 200) => {
  assert.equal(res.status, status);
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  return res.json();
};
const file = async (
  cookie,
  item,
  name,
  key = randomUUID(),
  bytes = fixtures[name],
) =>
  fetch(origin + "/api/intake/upload?itemId=" + item, {
    method: "POST",
    headers: {
      cookie,
      origin,
      "content-type": "application/pdf",
      "x-file-name": name,
      "idempotency-key": key,
    },
    body: bytes,
  });
try {
  const owner = await env.login("consultant"),
    member = await env.login("member"),
    outsider = await env.login("other");
  const workspaces = (await (await get("/api/workspaces", owner)).json())
    .workspaces;
  const personal = workspaces.find((w) => w.type === "PERSONAL");
  assert.ok(personal);
  assert.equal(
    (await get("/api/workspaces/" + personal.id + "/immigration", owner))
      .status,
    404,
  );
  assert.equal((await get("/app/w/demo-consultancy", owner)).status, 307);
  assert.equal((await get("/app?all=1", owner)).status, 200);
  assert.equal((await get(base)).status, 401);
  assert.equal((await get(base, outsider)).status, 404);
  assert.deepEqual((await check(await get(base, member))).cases, []);
  const form = {
    action: "create",
    reference: "WEB-001",
    applicant: "Sam Tan",
    ownerId: "demo-consultant",
    route: "EP",
    family: false,
    channel: "EMAIL",
    contact: "sam@example.test",
  };
  await check(await post(base, member, form), 404);
  await check(await post(base, owner, form, "https://cross-site.invalid"), 403);
  const { caseId } = await check(await post(base, owner, form));
  const selected = base + "?caseId=" + caseId;
  const state = async () => (await check(await get(selected, owner))).selected;
  const cmd = async (action, params = {}) =>
    check(
      await post(base, owner, {
        action,
        caseId,
        revision: (await state()).revision,
        ...params,
      }),
    );
  await check(await get(selected, member), 404);
  await cmd("confirm");
  const [passport, letter] = (await state()).items;
  const { link } = await cmd("link", { itemIds: [passport.id] });
  const token = new URL(link).hash.slice(1);
  assert.equal((await get("/intake")).status, 200);
  await check(await post("/api/intake", owner, {}), 403);
  await check(
    await post("/api/intake", "", { token }, "https://cross-site.invalid"),
    403,
  );
  const res = await post("/api/intake", "", { token });
  const header = res.headers.get("set-cookie");
  assert.ok(
    header?.includes("HttpOnly") &&
      /SameSite=strict/i.test(header) &&
      header.includes("Path=/api/intake"),
  );
  const cookie = header.split(";")[0];
  const portal = await check(res);
  assert.deepEqual(portal.items, [{ id: passport.id, label: "Passport" }]);
  assert.ok(!JSON.stringify(portal).includes(form.applicant));
  await check(await get(base, cookie), 401);
  await check(await file(cookie, letter.id, "passport.pdf"), 404);
  await check(
    await file(
      cookie,
      passport.id,
      "passport.pdf",
      randomUUID(),
      Buffer.alloc(5000001),
    ),
    413,
  );
  await check(
    await file(
      cookie,
      passport.id,
      "passport.pdf",
      randomUUID(),
      Buffer.from("invalid"),
    ),
    422,
  );
  const key = randomUUID();
  assert.equal(
    (await check(await file(cookie, passport.id, "passport.pdf", key)))
      .duplicate,
    false,
  );
  assert.equal(
    (await check(await file(cookie, passport.id, "passport.pdf", key)))
      .duplicate,
    true,
  );
  await check(await file(cookie, passport.id, "different-name.pdf", key), 409);
  const view = await state();
  const doc = base + "/documents/" + view.items[0].documents[0].id;
  for (const account of [member, outsider, cookie]) {
    for (const suffix of ["", "?page=1"])
      assert.ok([401, 404].includes((await get(doc + suffix, account)).status));
  }
  const bytes = await get(doc, owner);
  assert.equal(bytes.headers.get("x-content-type-options"), "nosniff");
  assert.ok(
    bytes.headers.get("content-disposition")?.startsWith("attachment;"),
  );
  assert.ok(
    Buffer.from(await bytes.arrayBuffer()).equals(fixtures["passport.pdf"]),
  );
  await cmd("revoke", { grantId: view.grants[0].id });
  await check(await post("/api/intake", cookie, {}), 403);
  await check(await post("/api/intake", "", { token }), 403);
  console.log(
    "PASS · HTTP workspace access, private uploads, rejection, restricted grant, original and revocation",
  );
  const business = await post("/api/workspaces", owner, {
    name: "Synthetic Business",
  });
  assert.equal(business.status, 201);
  const newWorkspaceId = (await business.json()).workspace.id;
  const logout = await fetch(origin + "/api/auth/session", {
    method: "DELETE",
    headers: { origin, cookie: owner },
  });
  assert.ok(
    logout.ok && logout.headers.get("set-cookie")?.includes("Max-Age=0"),
  );
  await env.restart();
  const fresh = await env.login("consultant");
  const after = (await (await get("/api/workspaces", fresh)).json()).workspaces;
  assert.ok(after.some((w) => w.id === newWorkspaceId));
  assert.equal(after.filter((w) => w.type === "PERSONAL").length, 1);
  assert.equal((await get(doc, fresh)).status, 200);
  console.log(
    "PASS · Password login, create business, sign out, restart, personal and business workspace recovery",
  );
} finally {
  await env.stop();
}
