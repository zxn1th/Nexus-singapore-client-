// Run with verify-live-gemini.mjs --workforce. No provider or browser response fixtures.
import { mkdtempSync, appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { assignments } from "./worker-assignments.mjs";
import { unsupportedDeadline } from "../../lib/nexus/execution/grounding.ts";
import { spokenWordCount, voiceoverWordRange, addedPromotion, addedRecurrence, countWords, inconsistentPriceLine, responseWordLimit } from "../../lib/nexus/execution/response-limits.ts";

export async function walkWorkforce({ base, api, page, read, button, calls, env }) {
  const { sourceId } = JSON.parse(readFileSync(".next/standalone/nexus-desktop-build.json", "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "nexus-workforce-results-"));
  console.log("Evidence", dir, sourceId);
  const save = (record) => appendFileSync(join(dir, "runs.jsonl"),
    JSON.stringify({ sourceId, ...record }).replace(/(?:AQ\.|AIza)[A-Za-z0-9_-]{20,}/g, "[redacted]") + "\n", { mode: 0o600 });
  const only = process.argv.find(a => a.startsWith("--only="))?.slice(7).split(",");
  const { deployments } = await read(api + "/workforce");
  const ids = deployments.map(d => d.agentKey);
  assert.deepEqual(ids.sort(), Object.keys(assignments).sort());
  assert.equal(ids.length, 62);
  if (only) assert.ok(only.length && only.every(k => ids.includes(k)));
  const jobs = Object.entries(assignments).filter(([key]) => !only || only.includes(key));
  await page.setViewportSize({ width: 375, height: 820 });
  const choose = page.getByRole("combobox", { name: "Choose an agent" });
  async function open() {
    await page.goto(base + "/workforce");
    await choose.waitFor();
    const expand = page.getByRole("button", { name: /^Show all \d+ agents$/ });
    if (await expand.isVisible()) await expand.click();
    assert.equal(await choose.locator("option").count(), 62);
  }
  await open();
  let faults = 0;
  let limited = 0;
  for (const [index, [key, [prompt, requirements, requiredTool]]] of jobs.entries()) {
    const d = deployments.find(a => a.agentKey === key);
    const url = api + "/deployments/" + d.id;
    console.log("WORK", index + 1, jobs.length, key);
    let passed = false;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const since = calls.length;
      const record = { key, name: d.displayName || d.name, prompt, attempt, started: new Date().toISOString() };
      try {
        await choose.selectOption(d.id, { timeout: 10000 });
        await page.getByRole("heading", { level: 1, name: record.name, exact: true }).waitFor({ timeout: 8000 });
        await button("Testing").click({ timeout: 8000 });
        await page.getByLabel("Custom task", { exact: true }).fill(prompt);
        const [res] = await Promise.all([
          page.waitForResponse(r => r.url().endsWith(url + "/test") && r.request().method() === "POST", { timeout: 335000 }),
          button("Run").click(),
        ]);
        const result = await res.json();
        const run = (await read(url + "/runs")).runs[0];
        Object.assign(record, {
          http: res.status(), status: result.status, content: result.content, summary: result.summary,
          model: run?.model, tokens: run?.tokenUsage, runId: run?.id, latency: result.latencyMs,
          tools: run?.tools.map(t => ({ key: t.toolKey, status: t.status })),
        });
        assert.ok(run && run.input === prompt.slice(0, 150) && run.status === result.status);
        assert.equal(JSON.parse(run.data).content, result.content);
        assert.ok(run.tools.every(t => t.agentRunId === run.id));
        await button("Copy Result").waitFor({ timeout: 12000 });
        const output = page.locator('div[style*="white-space: pre-wrap"]').filter({ hasText: (result.content || "").trim().slice(0, 32) });
        assert.ok((await output.allTextContents()).some(t => t.trim() === result.content.trim()));
        record.visible = true;
        record.missing = requirements.filter(re => !re.test(result.content)).map(re => re.source);
        const limit = responseWordLimit(prompt);
        if (limit && countWords(result.content) > limit) record.missing.push("word limit");
        if (inconsistentPriceLine(result.content)) record.missing.push("consistent price line");
        if (key === "nexus-social-media") {
          const timing = voiceoverWordRange(prompt);
          const spoken = spokenWordCount(result.content);
          if (!timing || spoken == null || spoken < timing.min || spoken > timing.max) record.missing.push("voiceover pacing");
        }
        if (key === "social_media" && unsupportedDeadline(result.content, prompt)) record.missing.push("no invented timing");
        if (key === "nb-movie-production" && !/\b(?:closed|locked|after hours|lights out|shuttered)\b/i.test(result.content)) record.missing.push("explicit closed setting");
        if (key === "nb-product-launch" && /\b(?:cartridges?|reservoir|piston|converter|disposable)\b/i.test(result.content)) record.missing.push("no assumed pen mechanism");
        if (key === "nb-email-gtm-outreach" && /\b(?:noticed|saw that|heard that|[Ii] know (?:you|that))\b/i.test(result.content)) record.missing.push("no unsupported personalization");
        if (key === "nb-commit-archaeologist" && !/\bC12\b/i.test(result.content)) record.missing.push("immediate green predecessor");
        if (key === "customer_reply_helper" && /\bGmail Drafts\b/i.test(result.content) &&
            !run.tools.some(t => t.toolKey === "gmail.create_draft" && t.status === "COMPLETED")) {
          record.missing.push("unconfirmed Gmail draft");
        }
        if (key === "nb-first-reader" && addedRecurrence(prompt, result.content)) record.missing.push("original frequency");
        if (key === "nb-vc-due-diligence" && (result.content.match(/\?/g) ?? []).length !== 1) record.missing.push("single diligence question");
        if (key === "creative" && /\b(?:today|tonight|tomorrow)\b/i.test(result.content)) record.missing.push("no assumed flyer date");
        if (key === "nb-legal-audit" && /\[agreed days\]\s+days\b|receipt of/i.test(result.content)) record.missing.push("preserve invoice trigger and units");
        if (["nexus-social-media", "social_media", "nb-product-launch", "nb-email-gtm-outreach", "nb-seo-audit", "marketing"].includes(key) && addedPromotion(prompt, result.content)) record.missing.push("no added promotion");
        if (key === "nb-customer-support" && /within \d+ hours/i.test(result.content)) record.missing.push("no unauthorized response promise");
        if (key === "nb-product-launch" && /typing/i.test(result.content)) record.missing.push("physical product");
        if (key === "automation" && !/atomic|unique|upsert/i.test(result.content)) record.missing.push("durable duplicate protection");
        if (key === "get_found_online" || key === "website_helper") {
          if (run.tools.some(t => t.toolKey === "browser.fetch_page" && t.status === "FAILED")) record.missing.push("check failed public reads");
          record.pages = run.tools.filter(t => t.toolKey === "browser.fetch_page" && t.status === "COMPLETED").map(t => {
            try {
              const data = JSON.parse(t.safeOutputSummary);
              return { title: data.title, h1: data.pageBasics?.h1, description: data.pageBasics?.metaDescription };
            } catch { return null; }
          });
          const observed = record.pages[0];
          if (!observed) record.missing.push("captured HTML evidence");
          else if (key === "website_helper" && !observed.h1?.length &&
              !/(?:no|missing|without|lacks?|absent)[^.!?\n]{0,25}(?:H1|heading)|(?:H1|heading)[^.!?\n]{0,30}(?:missing|absent|not found)/i.test(result.content)) {
            record.missing.push("no H1 in the HTML");
          }
        }
        if (requiredTool && !run.tools.some(t => t.toolKey === requiredTool && t.status === "COMPLETED")) record.missing.push(requiredTool);
      } catch (e) {
        record.error = e.name + " at live-workforce.mjs line " + e.stack?.match(/live-workforce\.mjs:(\d+)/)?.[1];
      }
      record.google = calls.slice(since);
      passed = record.visible && record.status === "COMPLETED" && !record.missing?.length &&
        record.tokens > 0 && record.model && record.google.some(c => c.status === 200 && c.model === record.model);
      record.checksPassed = Boolean(passed);
      save(record);
      console.log(passed ? "CHECKED" : "REVIEW", key, record.status, record.tokens, record.tools?.map(t => t.key), record.missing, record.error || "");
      const status = record.google.at(-1)?.status;
      limited = status === 429 ? limited + 1 : 0;
      if (limited >= 3 || status === 401 || status === 403) throw Error("Provider rejected further requests. See the saved receipts.");
      if (passed || attempt > 1 || record.tools?.length) break;
      if (record.error && !record.google.length) await open();
      else if ([429, 502, 503, 504].includes(status)) await delay(status === 429 ? 62000 : 3500);
      else break;
    }
    if (!passed) faults++;
    await delay(500);
  }
  const pending = await env.withDisposableDb(db => db.pendingAction.count());
  console.log("Walkthrough", jobs.length, "requiring review", faults, "pending actions", pending);
  assert.equal(pending, 0);
  if (faults) process.exitCode = 1;
}
