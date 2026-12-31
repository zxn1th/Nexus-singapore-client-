// Exercise the real app without GPU acceleration or live provider connections.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { startDemo } from "./lib/synthetic-demo.mjs";

const noStubs = process.argv.includes("--no-stubs");
let phase = "browser startup";
const check = label => {
  phase = label;
  console.log("Checking", label);
};
const executablePath = process.env.NEXUS_BROWSER_PATH;
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  headless: true,
  args: ["--disable-gpu", "--disable-webgl"],
  timeout: 90000,
});
const screenshots = process.env.NEXUS_TEST_SCREENSHOTS;

async function startMcpFixture() {
  const methods = [];
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/mcp") {
      response.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const { id, method } = JSON.parse(Buffer.concat(chunks));
    methods.push(method);
    const result = method === "server/discover" ? { capabilities: { tools: {} } } : { tools: [] };
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    endpoint: `http://127.0.0.1:${server.address().port}/mcp`,
    methods,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function run(publicEntry) {
  const mcpFixture = publicEntry && !noStubs ? await startMcpFixture() : undefined;
  let env;
  try {
    env = await startDemo({ publicEntry, isolateFiles: noStubs, mcpFixtureEndpoint: mcpFixture?.endpoint });
    const context = await browser.newContext({
      baseURL: env.origin, reducedMotion: "reduce", serviceWorkers: "block",
      viewport: { width: 1280, height: 830 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    const errors = [];
    const remote = [];
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin === env.origin) return route.continue();
      remote.push(true);
      return route.abort();
    });
    page.on("pageerror", error => errors.push(phase + " · " + error.name));
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 2 });
    const go = async route => {
      check(route);
      const result = await page.goto(route);
      assert.ok(result.ok());
    };
    async function inspect(name, widths = [1280, 375]) {
      for (const width of widths) {
        check(name + " at " + width);
        await page.setViewportSize({ width, height: width < 600 ? 790 : 830 });
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        assert.equal(await page.locator("canvas").count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
        if (name === "workspaces") {
          const overlay = await page.locator(".nexus-app.grid-view").evaluate(
            element => getComputedStyle(element, "::after").content,
          );
          assert.equal(overlay, "none", "The map vignette must not cover workspace cards");
        }
        const currentSection = page.locator('.subpage-tab-link[aria-current="page"]');
        if (await currentSection.count()) {
          await page.waitForFunction(() => {
            const section = document.querySelector('.subpage-tab-link[aria-current="page"]');
            if (!section?.parentElement) return false;
            const link = section.getBoundingClientRect();
            const nav = section.parentElement.getBoundingClientRect();
            return link.left >= nav.left - 1 && link.right <= nav.right + 1;
          });
        }
        if (screenshots) await page.screenshot({ path: path.join(screenshots, name + "-" + width + ".png"), animations: "disabled" });
      }
    }
    if (publicEntry) {
      for (const [route, label] of [["/", "landing"], ["/login", "login"], ["/signup", "signup"], ["/forgot-password", "recovery"]]) {
        await go(route);
        await page.locator("h1").first().waitFor();
        await inspect(label, [1280, 375, 320]);

      }
      await go("/forgot-password?oobCode=synthetic-form-only");
      await page.getByLabel("New password", { exact: true }).waitFor();
      assert.equal(await page.locator('input[type="password"]').count(), 2);
      check("Open a missing page");
      assert.equal((await page.goto("/missing-test-page")).status(), 404);
      await page.getByRole("heading", { name: "Page not found" }).waitFor();

      const cookie = await env.login("consultant");
      const separator = cookie.indexOf("=");
      await context.addCookies([{ name: cookie.slice(0, separator), value: cookie.slice(separator + 1), url: env.origin }]);
      await go("/app?all=1");
      await page.getByRole("button", { name: "New workspace", exact: true }).click();
      const createWorkspace = page.getByRole("dialog", { name: "Create a business workspace" });
      await createWorkspace.getByLabel("Workspace name").fill("Browser test workspace");
      await createWorkspace.getByRole("button", { name: "Create workspace", exact: true }).click();
      await page.getByRole("heading", { name: "Browser test workspace", exact: true }).waitFor();
      await page.waitForURL(/\/app\/w\/[^/]+$/);
      const welcome = page.getByRole("dialog", { name: "Welcome to NEXUS" });
      await welcome.getByRole("button", { name: "Close", exact: true }).click();
      await welcome.waitFor({ state: "hidden" });

      check("Return to all workspaces through the command palette");
      await page.keyboard.press("Control+k");
      const palette = page.getByRole("dialog", { name: "Command palette" });
      const paletteSearch = palette.getByRole("textbox", { name: "Search workspaces, agents and actions" });
      await paletteSearch.fill("All workspaces");
      await paletteSearch.press("Enter");
      await page.waitForURL(/\/app\?all=1$/);
      await page.getByRole("button", { name: /Meridian Advisory.*Business workspace/ }).click();
      await page.waitForURL(/\/app\/w\/demo-consultancy$/);

      await inspect("Workspace home", [1280, 375, 320]);
      if (!noStubs) {
        check("Display a streamed result from the command box");
        await page.setViewportSize({ width: 1280, height: 830 });
        const resultMessage = "Fixture result reached the execution window.";
        await page.route("**/api/nexus/command?stream=true", (route) => route.fulfill({
          contentType: "text/event-stream",
          body: `data: ${JSON.stringify({
            type: "command.result",
            result: { result: { content: resultMessage, status: "COMPLETED" } },
          })}\n\n`,
        }));
        await page.getByRole("textbox", { name: "Your instruction to NEXUS" }).fill("Verify the execution window");
        await page.getByRole("button", { name: "Send instruction" }).click();
        const resultWindow = page.locator(".nexus-result-window");
        await resultWindow.getByText(resultMessage, { exact: true }).waitFor();
        assert.equal(await resultWindow.getByText(/verified|verification checks/i).count(), 0);
        assert.equal(await resultWindow.getByText("Live Preview", { exact: true }).count(), 0);
        await resultWindow.getByRole("button", { name: "Minimize Window", exact: true }).press("Enter");
        const restore = page.getByRole("button", { name: "Restore result window", exact: true });
        await restore.waitFor();
        assert.ok(await restore.evaluate(el => document.activeElement === el));
        await restore.press("Space");
        await resultWindow.getByText(resultMessage, { exact: true }).waitFor();
        await inspect("Command result", [1280, 375, 320]);
        const inView = await resultWindow.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom <= innerHeight;
        });
        assert.ok(inView, "The entire result window fits on a narrow phone");
        await resultWindow.getByRole("button", { name: "Close Window", exact: true }).click();
        await resultWindow.waitFor({ state: "hidden" });
        // The execution panels may still be finishing their closing animation.
        await page.waitForTimeout(500);
        assert.equal(await resultWindow.count(), 0, "A dismissed result stays closed");
        assert.equal(await page.locator(".nexus-floating-modular-panel").count(), 0, "A finished run leaves the workspace accessible");
      }

      await page.setViewportSize({ width: 1280, height: 830 });
      await page.getByRole("button", { name: /Today.*Your morning summary/ }).click();
      await page.waitForURL(/\/today$/);
      await inspect("Today", [1280, 375, 320]);

      for (const label of ["AI Workforce", "Agent Catalogue", "AI Setup", "Integrations", "Second Brain", "Approvals", "Business Systems", "Boardroom", "Invoices", "Shopping List", "Getting Started", "Members", "Settings"]) {
        check(`Open ${label} from workspace navigation`);
        const nav = page.getByRole("navigation", { name: "Workspace sections" });
        const section = nav.getByRole("link", { name: label, exact: true });
        const toggle = page.getByRole("button", { name: "All workspace sections" });
        if (await toggle.isVisible()) await toggle.click();
        await section.click();
        await page.waitForFunction((name) =>
          document.querySelector('.subpage-tab-link[aria-current="page"]')?.innerText.trim() === name,
        label);
        await inspect(label, [1280, 375, 320]);
        const button = name => page.getByRole("button", { name, exact: true });
        if (label === "AI Workforce") {
          check("Choose every deployed agent on a narrow phone");
          const agents = page.getByRole("combobox", { name: "Choose an agent" });
          await agents.waitFor();
          const expand = page.getByRole("button", { name: /^Show all \d+ agents$/ });
          if (await expand.isVisible()) await expand.click();
          const deployed = await agents.locator("option").allTextContents();
          assert.ok(deployed.length > 1);
          for (const [index, name] of deployed.entries()) {
            await agents.selectOption({ index });
            await page.getByRole("heading", { level: 1, name: name.replace(/ · Paused$/, ""), exact: true }).waitFor();
          }
          console.log("Verified agent selection for", deployed.length, "deployments");
          await agents.selectOption({ index: 0 });
          check("Pause and resume the selected agent");
          await button("Pause").click();
          await page.getByText(/This agent is paused/).waitFor();
          await button("Resume").click();
          await button("Pause").waitFor();
          const sections = page.getByRole("group", { name: "Agent sections" });
          const selectSection = async name => {
            const tab = sections.getByRole("button", { name, exact: true });
            await tab.click();
            await sections.getByRole("button", { name, exact: true, pressed: true }).waitFor();
          };
          for (const name of ["Workflows", "Overview", "Intelligence", "Plugins", "Memory", "Runs", "Advanced", "Testing", "Settings"]) {
            check("Inspect agent " + name);
            await selectSection(name);
          }
          check("Persist agent settings through a reload");
          const slider = page.getByRole("slider", { name: "Reasoning temperature" });
          const before = await slider.inputValue();
          await slider.press("ArrowRight");
          const target = await slider.inputValue();
          assert.notEqual(target, before);
          const saved = page.waitForResponse(r => r.url().endsWith("/configure") && r.request().method() === "POST");
          await button("Save agent settings").click();
          assert.equal((await saved).ok(), true);
          await page.reload();
          await selectSection("Settings");
          assert.equal(await slider.inputValue(), target);
          await inspect("Agent settings", [375, 320]);
        }
        if (label === "Agent Catalogue") {
          check("Find an agent by name");
          const search = page.getByRole("searchbox", { name: "Search all agents" });
          await search.fill("Marketing Specialist");
          await page.getByText("Marketing Specialist", { exact: true }).first().waitFor();
          await search.fill("");
        }
        if (label === "Second Brain") {
          check("Save and inspect an indexed note");
          const title = "Browser note " + Date.now();
          const content = "A marigold delivery is scheduled for Thursday morning.";
          await button("Add Note").click();
          const note = page.getByRole("dialog", { name: "Add note" });
          await note.locator("#brain-noteTitle").fill(title);
          await note.locator("#brain-noteContent").fill(content);
          await inspect("Add note", [375, 320]);
          await note.getByRole("button", { name: "Save note" }).click();
          await note.waitFor({ state: "hidden" });
          const filter = page.getByLabel("Filter documents");
          await filter.fill(title);
          await page.getByText(title, { exact: true }).waitFor();
          await button("View passages").click();
          const passages = page.getByRole("dialog", { name: title });
          await passages.getByText(content).waitFor();
          await page.keyboard.press("Escape");
          await passages.waitFor({ state: "hidden" });
          check("Search indexed text and then show empty results");
          await button("Deep Retrieval").click();
          const query = page.getByLabel("Search document contents");
          await query.fill("marigold");
          await button("Search").click();
          await page.getByText(/matching passages? for “marigold”/).waitFor();
          await query.fill("xqvnonexistentword");
          await button("Search").click();
          await page.getByText(/No passages matched/).waitFor();
          await button("Repository").click();
          check("Upload, reload and remove temporary documents");
          const filename = "browser-" + Date.now() + ".txt";
          await button("Upload Document").click();
          const dialog = page.getByRole("dialog", { name: "Upload document" });
          await dialog.locator('input[type="file"]').setInputFiles({
            name: filename, mimeType: "text/plain", buffer: Buffer.from("Temporary office hours for a browser test."),
          });
          await dialog.getByRole("button", { name: "Upload and index" }).click();
          await dialog.waitFor({ state: "hidden" });
          await page.reload();
          for (const item of [title, filename.slice(0, -4)]) {
            await filter.fill(item);
            const doc = page.getByText(item, { exact: true });
            await doc.waitFor();
            page.once("dialog", async d => {
              if (d.message().includes(item)) await d.accept();
              else await d.dismiss();
            });
            await page.getByTitle("Delete document", { exact: true }).click();
            await doc.waitFor({ state: "hidden" });
          }
        }
        if (label === "Shopping List") {
          await page.getByRole("textbox", { name: "Item to buy" }).fill("Fixture tea");
          await page.getByRole("button", { name: "Add", exact: true }).click();
          await page.getByText("Fixture tea", { exact: true }).waitFor();
          await page.reload();
          await page.getByText("Fixture tea", { exact: true }).waitFor();
        }
        if (label === "Boardroom") {
          await page.getByRole("button", { name: "New decision", exact: true }).click();
          await page.getByRole("region", { name: "New Boardroom decision" }).waitFor();
          await inspect("New Boardroom decision", [1280, 375, 320]);
        }
      }

      check("Open, focus and dismiss chat from a workspace page");
      const chatButton = page.getByRole("button", { name: "Chat with NEXUS", exact: true });
      await chatButton.click();
      const chat = page.getByRole("dialog", { name: "Chat with NEXUS" });
      await chat.getByRole("button", { name: "Past chats" }).click();
      await chat.getByText("No past chats yet.", { exact: true }).waitFor();
      await inspect("Chat drawer", [1280, 375, 320]);
      await page.keyboard.press("Escape");
      await chat.waitFor({ state: "hidden" });
      assert.equal(await chatButton.evaluate((button) => button === document.activeElement), true);

      check("Open the integration setup guides and change the selected guide");
      const sectionsToggle = page.getByRole("button", { name: "All workspace sections" });
      if (await sectionsToggle.isVisible()) await sectionsToggle.click();
      await page.getByRole("navigation", { name: "Workspace sections" }).getByRole("link", { name: "Integrations" }).click();

      const search = page.getByRole("searchbox", { name: "Search integrations" });
      await search.fill("WhatsApp");
      await page.getByRole("heading", { name: "WhatsApp Business Cloud" }).waitFor();
      if (!noStubs) {
        let submitted;
        await page.route("**/api/workspaces/*/connectors", (route) => {
          if (route.request().method() !== "POST") return route.fallback();
          submitted = route.request().postDataJSON();
          return route.fulfill({ status: 400, json: { error: "Fixture could not verify this test account." } });
        });
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        const connectorDialog = page.getByRole("dialog");
        await connectorDialog.getByLabel("WhatsApp Phone Number ID").fill("109876543210987");
        await connectorDialog.getByLabel("System User Access Token").fill("mock-credential-no-provider");
        await connectorDialog.getByRole("button", { name: "Verify and connect" }).click();
        await connectorDialog.getByText("Fixture could not verify this test account.").waitFor();
        assert.deepEqual(submitted.config, { phoneNumberId: "109876543210987" });
        assert.deepEqual(submitted.credentials, { accessToken: "mock-credential-no-provider" });
        await inspect("WhatsApp setup", [375, 320]);
        await connectorDialog.getByRole("button", { name: "Cancel" }).click();

        check("Review Google Drive permissions and recover from a provider error");
        await search.fill("Google Drive");
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        await connectorDialog.getByText(/Reads your Drive files/).waitFor();
        await page.route("**/api/connectors/oauth/authorize/google_drive?*", (route) =>
          route.fulfill({ status: 400, json: { error: "Fixture provider sign-in blocked." } }));
        await connectorDialog.getByRole("button", { name: "Continue to Google Drive" }).click();
        await connectorDialog.getByText("Fixture provider sign-in blocked.").waitFor();
        await connectorDialog.getByRole("button", { name: "Cancel" }).click();

        check("Connect MCP using a local Streamable HTTP server");
        await page.unroute("**/api/workspaces/*/connectors");
        await search.fill("MCP");
        await page.getByRole("heading", { name: /Model Context Protocol/ }).waitFor();
        await page.getByRole("button", { name: "Connect", exact: true }).click();
        await connectorDialog.getByLabel("MCP server URL").fill(mcpFixture.endpoint);
        await connectorDialog.getByLabel("Bearer token (optional)").waitFor();
        await inspect("MCP setup", [375, 320]);
        const connectionResponse = page.waitForResponse((response) =>
          response.url().endsWith("/connectors") && response.request().method() === "POST");
        await connectorDialog.getByRole("button", { name: "Verify and connect" }).click();
        const connected = await connectionResponse;
        assert.equal(connected.ok(), true);
        assert.deepEqual(connected.request().postDataJSON().credentials, {});
        assert.deepEqual(mcpFixture.methods, ["server/discover", "tools/list"]);
        await connectorDialog.waitFor({ state: "hidden" });

        check("Grant a workspace agent permission to list MCP tools");
        await page.getByRole("button", { name: "Add server", exact: true }).waitFor();
        await page.getByRole("button", { name: "Permissions", exact: true }).click();
        await connectorDialog.getByText("No access", { exact: true }).first().waitFor();
        await connectorDialog.getByText("List MCP tools", { exact: true }).first().click();
        assert.equal(await connectorDialog.getByRole("checkbox", { name: "List MCP tools" }).first().isChecked(), true);
        await connectorDialog.getByRole("button", { name: "Save permissions" }).click();
        await connectorDialog.waitFor({ state: "hidden" });
      }
      await page.getByRole("link", { name: "Setup guides", exact: true }).click();
      await page.getByRole("heading", { name: "Integration setup guides" }).waitFor();
      for (const key of ["google_gmail", "google_calendar", "google_drive"]) {
        await page.getByRole("searchbox", { name: "Search setup guides" }).fill(key);
        const callback = page.getByRole("region", { name: "OAuth callback" }).locator("code");
        assert.equal(await callback.textContent(), env.origin + "/api/connectors/oauth/callback/" + key);
      }
      await page.getByRole("searchbox", { name: "Search setup guides" }).fill("WhatsApp");
      await page.getByRole("heading", { name: "WhatsApp Business Cloud" }).waitFor();
      await inspect("Integration setup guides", [1280, 375, 320]);

      if (process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE === "legacy") {
        for (const route of ["packs", "real-estate", "product-finder", "safety"]) {
          await go(`/app/w/demo-consultancy/${route}`);
          await page.getByRole("heading", { level: 1 }).first().waitFor();
          await inspect(route, [1280, 375, 320]);
        }
      }
    } else {
      // A disconnected adapter reports offline even when the local server is reachable.
      // Keep loopback networking available and apply the flag only to the demo dashboard.
      await page.addInitScript(origin => {
        if (location.origin === origin && location.hostname === "127.0.0.1" &&
            location.pathname === "/app/w/demo-consultancy/immigration") {
          Object.defineProperty(navigator, "onLine", { get: () => false });
        }
      }, env.origin);
      await go("/demo");
      await inspect("demo", [1280, 320, 375]);
      await page.getByRole("button", { name: "Sign in to synthetic demo" }).click();
      const all = page.getByRole("link", { name: "All workspaces" });
      await all.waitFor();
      check("load the loopback workspace offline and operate the case guide by keyboard");
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      await page.getByRole("heading", { name: "Case overview" }).waitFor();
      const guide = page.locator("summary").filter({ hasText: /^How to try a sample case$/ });
      const instructions = page.locator("details").filter({ has: guide }).getByRole("listitem");
      await guide.focus();
      await page.keyboard.press("Enter");
      await instructions.first().waitFor();
      assert.equal(await instructions.count(), 5);
      await instructions.filter({ hasText: "corrected-payslip.pdf" }).waitFor();
      await inspect("case-guide", [1280, 375]);
      await page.keyboard.press("Space");
      await instructions.first().waitFor({ state: "hidden" });
      await all.click();
      const consultancy = page.getByRole("button", { name: /Meridian Advisory.*Immigration cases/ });
      await consultancy.waitFor();
      await inspect("workspaces", [375, 1280]);
      check("automatic grid fallback when WebGL is unavailable");
      await page.getByRole("button", { name: "3D view", exact: true }).click();
      await page.waitForFunction(() => localStorage.getItem("nexus.workspace.view") === "grid");
      await consultancy.waitFor();
      await consultancy.focus();
      await page.keyboard.press("Enter");
      await all.waitFor();
      await page.getByRole("link", { name: "Settings", exact: true }).click();
      await page.getByRole("heading", { name: "Immigration workspace" }).waitFor();
      await inspect("case-settings");
      await go("/app/profile");
      const name = page.getByLabel("Display name", { exact: true });
      await name.waitFor();
      await inspect("profile");
      check("edit and reload a temporary profile");
      await name.fill("Fixture Consultant");
      await page.getByRole("button", { name: "Save changes" }).click();
      await page.getByText("Profile saved", {exact: true}).first().waitFor();
      await page.reload();
      assert.equal(await name.inputValue(), "Fixture Consultant");
      await go("/app/settings");
      await page.locator("select").first().waitFor();
      await inspect("preferences");
    }
    assert.deepEqual(errors, []);
    assert.equal(remote.length, 0);
    await context.close();
  } finally {
    await env?.stop();
    await mcpFixture?.stop();
  }
}
try {
  await run(true);
  await run(false);
  console.log("PASS · Public entry, workspace navigation, app views, chat, case guide, preferences and grid fallback at desktop and phone widths");
} catch (error) {
  const line = error.stack?.match(/verify-interface\.mjs:(\d+):/);
  console.error("Failed at", phase, line ? "line " + line[1] : "", error.name, error.message?.split("\n").slice(0, 5).join("\n"));
  process.exitCode = 1;
} finally { await browser.close(); }
