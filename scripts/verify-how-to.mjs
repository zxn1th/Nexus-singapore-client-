// Checks the quick "how do I ..." answers from NEXUS's own guides. Run: npm run test:how-to
import assert from "node:assert/strict";
const { answerHowTo, isHowToQuestion } = await import("../lib/nexus/help/how-to.ts");
const WS = "ws123";
const ask = (q) => answerHowTo(q, WS);
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

const cases = {
  "How do I connect Gmail?": ["google_gmail", "/app/w/ws123/connections"],
  "how can i connect my outlook": ["microsoft_365", "Open Integrations"],
  "How do I turn on the morning brief?": ["brief", "/app/w/ws123/today"],
  "how do i chat with nexus on telegram": ["telegram_chat", "Chat with NEXUS on Telegram"],
  "How do I buy NEXUS?": ["trial", "S$29 a month"],
  "how much does it cost? how do i pay for nexus": ["trial", "7-day free trial"],
  "How do I make an invoice?": ["paynow_invoices", "/app/w/ws123/invoices"],
  "how do I set up my AI key": ["ai", "/app/w/ws123/ai"],
  "where do I approve things": ["approvals", "/app/w/ws123/approvals"],
  "how do i reply to nexus": ["reply", "Reply box"],
  "how do I use the shopping list": ["lifestyle_shopping", "no login needed"],
};
for (const [q, [topic, text]] of Object.entries(cases)) {
  const a = ask(q);
  ok(a, `answered: ${q}`);
  ok(a.topic === topic, `${q} -> ${a.topic}, expected ${topic}`);
  ok(a.text.includes(text), `${q} answer mentions ${text}`);
}
for (const q of [
  "How do I get from Jurong East to Raffles Place by MRT?",
  "Grab to Tampines from Bukit Panjang at 8am tomorrow",
  "Add eggs to my shopping list",
  "Make an invoice for Tan Bakery: 2 cakes at $45",
  "how do I cook chicken rice",
  "what is my flat worth",
  "Do a risk assessment for erecting scaffold",
]) ok(ask(q) === null, `left for the assistants: ${q}`);
ok(isHowToQuestion("how do I connect slack") && !isHowToQuestion("connect slack"), "needs how-to wording");
console.log(`how-to: ${n} checks passed`);
{
  const gmail = answerHowTo("How do I connect Gmail?", "ws1").text;
  assert.ok(!/\d\.\s+\d\./.test(gmail), "no doubled numbers");
  assert.match(gmail, /one-time developer setup/);
  assert.match(gmail, /press \*\*Guide\*\*/);
  const ms = answerHowTo("how do I connect outlook", "ws1").text;
  assert.match(ms, /Press Connect and sign in/);
  console.log("how-to: plain answers ok");
}
