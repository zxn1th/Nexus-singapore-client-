// Stripe API units differ from Intl defaults for currencies such as ISK and UGX,
// which Stripe still represents in hundredths. https://docs.stripe.com/currencies
const wholeUnits = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA",
  "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF",
]);

export function stripeAmount(minor: number, currency: string): number {
  return wholeUnits.has(currency.toUpperCase()) ? minor : minor / 100;
}

export function formatStripeAmount(minor: number, currency: string): string {
  const code = currency.toUpperCase();
  const amount = stripeAmount(minor, code).toFixed(wholeUnits.has(code) ? 0 : 2);
  return code === "USD" ? `$${amount} USD` : `${amount} ${code}`;
}

export type CurrencyTotals = Record<string, number>;

export function sumStripeAmounts(invoices: { currency: string; amountPaidCents: number }[]): CurrencyTotals {
  const totals: CurrencyTotals = {};
  for (const invoice of invoices) {
    const code = invoice.currency.toUpperCase();
    totals[code] = (totals[code] ?? 0) + invoice.amountPaidCents;
  }
  return totals;
}

export function formatStripeTotals(totals: CurrencyTotals): string {
  return Object.keys(totals).sort().map(code => formatStripeAmount(totals[code], code)).join(" · ") || "$0.00";
}
