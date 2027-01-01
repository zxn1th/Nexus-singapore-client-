// Checks the easy-mode pieces: page help, the first-open plan, the phone helper and the home circles.
// Run: npm run test:easy-mode
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const { helpForPath, SUPPORT_TELEGRAM_URL } = await import("../lib/nexus/help/page-help.ts");
const { planFor, readSavedAnswers, stepHref, cleanName, phoneLinkedFrom, gmailConnectedFrom } = await import("../lib/nexus/welcome.ts");
const { pickChat, cleanBotToken, looksLikeBotToken, qrSvg, newLinkCode } = await import("../lib/nexus/telegram-setup.ts");
const { CO_NEURAL_CORES, corePage } = await import("../lib/nexus/seed.ts");
const { answerHowTo } = await import("../lib/nexus/help/how-to.ts");

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// Page help
ok(helpForPath("/app").title === "Your home screen", "home help on /app");
ok(helpForPath("/app/w/abc").title === "Your home screen", "home help on a workspace");
ok(helpForPath("/app/w/abc/invoices").title === "Invoices", "invoices help");
ok(helpForPath("/app/w/abc/shopping").title === "Shopping list", "shopping help");
ok(helpForPath("/app/w/abc/second-brain/x").title === "My files", "nested page uses its section");
ok(helpForPath("/app/w/abc/unknown-page").title === "Your home screen", "unknown page falls back");
ok(SUPPORT_TELEGRAM_URL === "https://t.me/Nexusaios", "support link is Karthik's Telegram");
for (const p of ["today", "ai", "invoices", "shopping", "second-brain", "connections", "approvals", "setup"]) {
  const h = helpForPath(`/app/w/x/${p}`);
  ok(h.lines.length === 2 && h.lines.every((l) => l.length > 10 && l.length < 140), `help for ${p} is two short lines`);
}

// First-open plan
const base = { name: "Ali", needs: [], email: "none", telegram: false };
const opts = { aiConnected: false, supportUrl: SUPPORT_TELEGRAM_URL };
ok(planFor(base, opts)[0].id === "ai", "connecting the AI comes first");
ok(planFor(base, { ...opts, aiConnected: true }).length === 0, "nothing to do when AI is on and nothing picked");
const full = planFor({ name: "Ali", needs: ["paid", "shopping", "emails", "brief", "files"], email: "outlook", telegram: true }, opts);
ok(full.map((s) => s.id).join(",") === "ai,brief,telegram,outlook,paid,shopping,files", "plan order");
ok(full.find((s) => s.id === "brief").automatic === true, "morning summary is switched on automatically");
const gmail = planFor({ ...base, email: "gmail" }, opts).find((s) => s.id === "gmail");
ok(gmail && gmail.href === "connections" && /sign in with Google/.test(gmail.detail), "Gmail is one tap: connect and sign in with Google");
ok(stepHref(full[0], "ws 1") === "/app/w/ws%201/setup", "step link inside the workspace");
ok(stepHref(gmail, "ws") === "/app/w/ws/connections", "Gmail step opens Connect apps");
ok(stepHref({ id: "x", title: "x", detail: "x", href: SUPPORT_TELEGRAM_URL }, "ws") === SUPPORT_TELEGRAM_URL, "external step link stays as is");
ok(stepHref(full.find((s) => s.id === "telegram"), "w") === "/app/w/w/today#phone", "phone step goes to the helper");
for (const s of full.filter((s) => !/^https?:/.test(s.href))) {
  const page = s.href.split("#")[0];
  ok(existsSync(`app/app/w/[workspaceId]/${page}/page.tsx`), `plan page exists: ${page}`);
}

// A step that is already done is left out of the plan
const wantsAll = { name: "Ali", needs: ["paid", "shopping", "emails", "brief", "files"], email: "gmail", telegram: true };
const ids = (o) => planFor(wantsAll, { ...opts, ...o }).map((s) => s.id).join(",");
ok(ids({}) === "ai,brief,telegram,gmail,paid,shopping,files", "nothing done yet: every step is listed");
ok(ids({ phoneLinked: true }) === "ai,brief,gmail,paid,shopping,files", "phone already linked: the phone step is not listed");
ok(ids({ gmailConnected: true }) === "ai,brief,telegram,paid,shopping,files", "Gmail already connected: the Connect Gmail step is not listed");
ok(ids({ aiConnected: true }) === "brief,telegram,gmail,paid,shopping,files", "AI already connected: the AI step is not listed");
ok(ids({ aiConnected: true, phoneLinked: true, gmailConnected: true }) === "brief,paid,shopping,files", "all three done: none of them is listed");
ok(ids({ phoneLinked: false, gmailConnected: false }) === ids({}), "not done is the same as not known");
ok(planFor({ ...base, telegram: true, email: "gmail" }, { ...opts, aiConnected: true, phoneLinked: true, gmailConnected: true }).length === 0, "nothing left to do: the plan is empty");
ok(planFor({ ...base, email: "outlook" }, { ...opts, gmailConnected: true }).some((s) => s.id === "outlook"), "a connected Gmail does not hide the Outlook step");
ok(phoneLinkedFrom({ telegram: { connected: true, hasChat: true } }) === true, "phone is linked when the bot is connected and the chat is known");
ok(!phoneLinkedFrom({ telegram: { connected: true, hasChat: false } }) && !phoneLinkedFrom({ telegram: { connected: false, hasChat: false } }), "a bot without a linked chat is not done yet");
ok(!phoneLinkedFrom(null) && !phoneLinkedFrom({}) && !phoneLinkedFrom("x") && !phoneLinkedFrom({ telegram: { connected: "yes", hasChat: 1 } }), "a failed or odd answer counts as not linked");
ok(gmailConnectedFrom({ connections: [{ connectorKey: "telegram", status: "CONNECTED" }, { connectorKey: "google_gmail", status: "CONNECTED" }] }) === true, "Gmail is connected when its connection says CONNECTED");
ok(!gmailConnectedFrom({ connections: [{ connectorKey: "google_gmail", status: "ERROR" }, { connectorKey: "google_calendar", status: "CONNECTED" }] }), "a broken Gmail connection, or only Calendar, is not Gmail connected");
ok(!gmailConnectedFrom(null) && !gmailConnectedFrom({}) && !gmailConnectedFrom({ connections: "x" }) && !gmailConnectedFrom({ connections: [null, 3] }), "a failed or odd answer counts as not connected");
const welcomeUi = readFileSync("components/nexus/FirstRunWelcome.tsx", "utf-8");
ok(/planFor\(answers, \{ aiConnected: done\.ai, phoneLinked: done\.phone, gmailConnected: done\.gmail,/.test(welcomeUi), "the welcome screen passes what is already done to the plan");
ok(welcomeUi.includes("phoneLinkedFrom(brief)") && welcomeUi.includes("gmailConnectedFrom(connectors)"), "and reads it from the morning-summary and Connect apps answers");

ok(readSavedAnswers(null) === null && readSavedAnswers("{bad") === null, "bad saved answers are ignored");
const saved = readSavedAnswers(JSON.stringify({ name: "  Ali  Tan ", needs: ["paid", "hack"], email: "yahoo", telegram: "yes" }));
ok(saved.name === "Ali Tan" && saved.needs.join() === "paid" && saved.email === "none" && saved.telegram === false, "saved answers are cleaned");
ok(cleanName("x".repeat(100)).length === 60, "names are capped");

// Phone helper
ok(cleanBotToken(' "123456789:AAH_abcdefghijklmnopqrstuvwxyz0123456" ') === "123456789:AAH_abcdefghijklmnopqrstuvwxyz0123456", "pasted code is cleaned");
ok(looksLikeBotToken("123456789:AAH_abcdefghijklmnopqrstuvwxyz0123456"), "real-looking code accepted");
ok(!looksLikeBotToken("hello") && !looksLikeBotToken("123:abc"), "wrong codes rejected");
const CODE = "482913";
ok(pickChat(null, CODE) === null && pickChat([], CODE) === null, "no messages, no chat");
const chat = pickChat([
  { message: { text: "/start 482913", chat: { id: 11, type: "private", first_name: "Ali" } } },
  { message: { text: "/start 482913", chat: { id: -5, type: "group", title: "G" } } },
  { message: { text: "hi", chat: { id: 99, type: "private", first_name: "Stranger" } } },
], CODE);
ok(chat && chat.id === "11" && chat.name === "Ali", "only the chat that sent the code is linked; a stranger messaging last is ignored");
ok(pickChat([{ message: { text: "482913", chat: { id: 7, type: "private", first_name: "Bo" } } }], CODE)?.id === "7", "typing the number alone works");
ok(pickChat([{ message: { text: "/start 111111", chat: { id: 8, type: "private" } } }], CODE) === null, "a wrong code is ignored");
ok(pickChat([{ message: { text: "/start 482913", chat: { id: 8, type: "private" } } }], "abc") === null, "a bad code never matches");
ok(Array.from({ length: 20 }, newLinkCode).every((c) => /^\d{6}$/.test(c)), "link codes are six digits");
const svg = await qrSvg("https://t.me/BotFather");
ok(svg.startsWith("<svg") && !/<script/i.test(svg), "QR code is a plain SVG");

// Home circles
ok(CO_NEURAL_CORES.length === 6, "six circles");
const expectedLabels = process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE === "legacy"
  ? "Today,Invoices,Shopping list,Approvals,Connect apps,My files"
  : "Today,Chat,Agents,Approvals,Connect apps,My files";
ok(CO_NEURAL_CORES.map((c) => c.label).join(",") === expectedLabels, "plain circle names for the selected profile");
for (const c of CO_NEURAL_CORES) {
  ok(corePage(c.id) === c.page && existsSync(`app/app/w/[workspaceId]/${c.page}/page.tsx`), `circle ${c.label} opens a real page`);
  ok(!/core|router|synthesis|cognitive/i.test(`${c.label} ${c.role}`), `no tech words on ${c.label}`);
}
ok(corePage("core") === null && corePage("finance") === null, "other nodes are not pages");

// Shopping how-to now opens the shopping page
ok(answerHowTo("how do I use the shopping list", "w1").text.includes("/app/w/w1/shopping"), "shopping how-to opens the page");

console.log(`easy mode: ${n} checks passed`);
