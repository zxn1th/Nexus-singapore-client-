import assert from "node:assert/strict";

export async function invoice(page, { base, button, json }) {
  await page.goto(base + "/invoices");
  await page.getByLabel(/Your name or business name/).fill("Synthetic supplier");
  await page.getByLabel(/Mobile number/).filter({ visible: true }).last().fill("91234567");
  await button(page, "Save PayNow details").click();
  await button(page, "New invoice").click();
  await page.getByLabel("Customer", { exact: true }).fill("Inventory test customer");
  for (let n = 1; n <= 3; n++) {
    if (n > 1) await button(page, "Add a line").click();
    await page.getByLabel("Item " + n, { exact: true }).fill("Partial unit " + n);
    await page.getByLabel("Quantity " + n, { exact: true }).fill("0.333");
    await page.getByLabel("Price " + n, { exact: true }).fill("1");
  }
  await page.getByText(/Total .*0\.99/).waitFor();
  await button(page, "Make invoice").click();
  const qr = async () => {
    const file = page.waitForEvent("download");
    await button(page, "QR only").click();
    const { buffer } = await import("node:stream/consumers");
    return buffer(await (await file).createReadStream());
  };
  const before = await qr();
  assert.ok(before.length > 100);
  assert.equal((await json(page, "/invoices")).summary.owed, 0.99);
  await button(page, "Change PayNow details").click();
  await page.getByLabel(/Mobile number/).filter({ visible: true }).last().fill("98765432");
  await button(page, "Save PayNow details").click();
  await button(page, "Change PayNow details").waitFor();
  assert.deepEqual(await qr(), before, "the original invoice keeps its payment destination");
  await button(page, "Mark paid").click();
  await page.getByText(/Nobody owes you/).waitFor();
  assert.equal((await json(page, "/invoices")).summary.owed, 0);
  console.log("PASS Invoice created, QR downloaded twice across payee change, payment recorded");
}

export async function memberChecks({ base, env, session }) {
  const page = await session();
  const cookie = await env.login("member");
  const [name, value] = cookie.split("=");
  await page.context().addCookies([{ url: env.origin, name, value }]);
  await page.goto(base + "/workforce/catalogue");
  await page.getByRole("link", { name: "View", exact: true }).first().waitFor();
  assert.equal(await page.getByRole("button", { name: /Deploy Agent|Request Quote/i }).count(), 0);
  const work = "/api/workspaces/demo-consultancy/customer-work";
  assert.equal((await page.request.get(work)).status(), 403);
  assert.equal((await page.request.post(work, { headers: { origin: env.origin }, data: {} })).status(), 403);
  await page.goto(base + "/invoices");
  await page.getByText(/Ask a workspace owner/).waitFor();
  assert.equal(await page.getByRole("button", { name: /Save PayNow|Change PayNow/ }).count(), 0);
  await page.context().close();
  console.log("PASS Member sees read-only PayNow and catalogue actions");
}
