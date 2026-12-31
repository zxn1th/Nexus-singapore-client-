// Arithmetic checks only. No credentials, network, payment events or provider responses.
import assert from "node:assert/strict";
import { formatStripeTotals, stripeAmount, sumStripeAmounts } from "../lib/stripe/amounts.ts";

for (const [code, minor, expected] of [
  ["USD", 1099, 10.99], ["sgd", 450, 4.5], ["JPY", 500, 500],
  ["krw", 5300, 5300], ["isk", 500, 5], ["ugx", 500, 5],
  ["twd", 140, 1.4], ["HUF", 1045, 10.45], ["vnd", -1000, -1000],
]) {
  assert.equal(stripeAmount(minor, code), expected, code);
}

const totals = sumStripeAmounts([
  { currency: "usd", amountPaidCents: 125 },
  { currency: "USD", amountPaidCents: 200 },
  { currency: "jpy", amountPaidCents: 500 },
]);
assert.deepEqual(totals, { USD: 325, JPY: 500 });
assert.equal(formatStripeTotals(totals), "500 JPY · $3.25 USD");
console.log("PASS Stripe amount conversion, separate currency totals and display");
