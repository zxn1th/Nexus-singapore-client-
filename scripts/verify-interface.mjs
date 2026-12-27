// Exercise the real app without GPU acceleration or live provider connections.
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright";
import { startDemo } from "./lib/synthetic-demo.mjs";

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

async function run(publicEntry) {
  const env = await startDemo({ publicEntry });
  try {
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
    page.on("pageerror", () => errors.push(phase));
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
  } finally { await env.stop(); }
}
try {
  await run(false);
  await run(true);
  console.log("PASS · Reduced motion, disabled GPU and WebGL, 2× CPU slowdown, offline loopback, keyboard guide, grid, profile and public entry");
} catch (error) {
  const line = error.stack?.match(/verify-interface\.mjs:(\d+):/);
  console.error("Failed at", phase, line ? "line " + line[1] : "", error.name);
  process.exitCode = 1;
} finally { await browser.close(); }
