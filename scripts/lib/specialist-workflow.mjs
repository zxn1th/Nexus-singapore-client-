import assert from "node:assert/strict";
import { customerProduct } from "../../lib/nexus/customer-work/products.ts";

const packKeys = {
  "interior-design": "interior_design",
  renovation: "renovation_contractor",
  "car-workshop": "car_workshop",
  "car-dealer": "car_dealer",
  insurance: "insurance_agent",
  barber: "barber",
  property: "property_agent",
};

async function enablePack(page, base, request, key) {
  const { packs } = await request("/packs");
  assert.deepEqual(packs.map(pack => pack.key), [key]);
  await page.goto(base + "/packs");
  const section = page.getByRole("region", { name: packs[0].name, exact: true });
  const toggle = section.getByRole("checkbox");
  const saved = page.waitForResponse(response =>
    response.url().endsWith("/packs") && response.request().method() === "POST");
  await toggle.click();
  assert.equal((await saved).status(), 200);
  const link = section.locator('a[href*="?ask="]').first();
  await link.waitFor();
  await page.reload();
  await link.waitFor();
  assert.ok(await toggle.isChecked());
  const [pack] = (await request("/packs")).packs;
  assert.ok(pack.enabled && pack.jobs.length);
  const starter = pack.jobs[0].starter;
  assert.equal(new URL(await link.getAttribute("href"), page.url()).searchParams.get("ask"), starter);
  await link.click();
  const input = page.getByRole("textbox", { name: "Your instruction to NEXUS" });
  await input.waitFor();
  await page.waitForFunction(text => Array.from(document.querySelectorAll("textarea,input"))
    .some(field => field.value === text), starter);
  console.log("PASS enabled", pack.name, "and opened its first job in chat after reload");
}

async function property(request) {
  const { lead } = await request("/real-estate", {
    action: "addLead",
    lead: { name: "Sample buyer", email: "buyer@example.test", source: "WEBSITE", consent: "YES" },
  });
  assert.equal(lead.nextQuestion, "budget");
  await request("/real-estate", { action: "updateLead", id: lead.id, patch: { budgetSgd: 850000 } });
  const { leads } = await request("/real-estate?view=leads");
  assert.equal(leads.find(item => item.id === lead.id).budgetSgd, 850000);
}

async function safety(request) {
  await request("/safety", { enabled: true, siteName: "Sample site" });
  const { record } = await request("/safety/records", {
    kind: "TALK",
    data: { date: "2026-12-02", topic: "Site induction", points: ["Register attendance"], attendees: ["Sample worker"] },
  });
  const { records } = await request("/safety/records?kind=TALK");
  assert.equal(records.find(item => item.id === record.id).data.topic, "Site induction");
}

async function commerce(page, env, request) {
  const access = await page.request.post("/api/product-finder/access", {
    headers: { origin: env.origin }, data: { mode: "OWNER" },
  });
  assert.equal(access.status(), 200);
  const { items } = await request("/product-finder");
  assert.ok(items.length);
  const path = "/product-finder/" + items[0].id;
  await request(path, { action: "save", saved: true });
  assert.deepEqual((await request("/product-finder?view=saved")).items.map(item => item.id), [items[0].id]);
  await request(path, { action: "save", saved: false });
  assert.deepEqual((await request("/product-finder?view=saved")).items, []);
}

// Run after the shared browser journey, against a real product build and an isolated database.
export async function verifySpecialist({ page, env, base, api }) {
  const profile = process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE;
  const product = customerProduct(profile);
  assert.ok(product.speciality, "Select a specialist profile");
  async function request(path, data) {
    const response = await page.request.fetch(api + path, {
      method: data ? "POST" : "GET", headers: { origin: env.origin }, data,
    });
    assert.ok(response.ok(), path + " HTTP " + response.status() + " " + (response.ok() ? "" : await response.text()));
    return response.json();
  }
  await page.goto(base + "/customers");
  await page.getByText(product.brand + " · " + product.assistant, { exact: true }).waitFor();
  const board = await request("/customer-work");
  assert.equal(board.items[0].product, profile);
  assert.match(board.items[0].draft, /Tuesday/);
  const forbidden = profile === "commerce" ? "/real-estate" : "/product-finder";
  for (const prefix of [api, base]) {
    assert.equal((await page.request.get(prefix + forbidden)).status(), 404);
  }
  const pack = packKeys[profile];
  if (pack) await enablePack(page, base, request, pack);
  if (profile === "property") await property(request);
  if (profile === "site-safety") await safety(request);
  if (profile === "commerce") await commerce(page, env, request);
  await env.restart();
  await page.goto(base + "/customers");
  await page.getByLabel("Review draft").waitFor();
  assert.match(await page.getByLabel("Review draft").inputValue(), /Tuesday/);
  console.log("PASS", profile, "industry workflow, feature restrictions and draft recovery after server restart");
}
