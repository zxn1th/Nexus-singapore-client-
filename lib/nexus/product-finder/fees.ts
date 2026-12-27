/**
 * Shopee Singapore seller fees, as a config with its sources and the date checked. Replaces the old
 * flat 15% estimate. Rates were read on Shopee's own Seller Education Hub, logged out, on 1 Dec 2026
 * (Owner's fee file: Projects\shiok-gadgets\shopee-fees-2026-12.md). Live rates inside Seller
 * Centre were NOT checked (they need a login). Which category a product sits in, and its weight
 * tier, are assumptions, so those are labelled estimate on the page. Pure: no server imports.
 */

export const SHOPEE_SG_FEES = {
  platform: "Shopee SG",
  sellerType: "Local non-Mall seller, not on Promo Xtra (PXP), shipping with SPX Express",
  checkedOn: "2026-12-01",
  /** Most categories after the first 120 days. Electronics are capped at S$60 per item. */
  commissionPct: 14.17,
  commissionCapSgd: 60,
  /** New sellers pay 0% commission for the first 120 days of seller activity. */
  newSellerCommissionPct: 0,
  newSellerDays: 120,
  /** Of the final payment, including buyer-paid shipping, rounded UP to the cent. */
  transactionFeePct: 3.27,
  buyerShippingSgd: 1.99,
  /** Seller-paid SPX Express shipping by parcel weight. */
  sellerShipping: [
    { tier: "under 1 kg", maxKg: 1, sgd: 2.3 },
    { tier: "1 to 5 kg", maxKg: 5, sgd: 3.21 },
    { tier: "5 to 10 kg", maxKg: 10, sgd: 3.79 },
  ],
  /** Optional: only if the seller joins Promo Xtra. */
  pxp: { commissionPct: 10.9, serviceFeePct: 5.45, campaignServiceFeePct: 6.54, capSgd: 60 },
  sources: {
    fees: "https://seller.shopee.sg/edu/article/13107/seller-fees",
    shipping: "https://seller.shopee.sg/edu/article/1104/shipping-fee-rates-shopee-supported-logistics",
    pxp: "https://seller.shopee.sg/edu/article/7083/about-coins-cashback-programme",
    announcement: "https://seller.shopee.sg/edu/article/28102",
  },
} as const;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ceilCent = (n: number) => Math.ceil(round2(n * 100) - 1e-9) / 100;

export type ShippingTier = (typeof SHOPEE_SG_FEES.sellerShipping)[number]["tier"];

export interface FeeLine {
  key: "commission" | "transaction" | "shipping";
  label: string;
  rate: string;
  amount: number;
  url: string;
  note: string | null;
}
export interface ShopeeFees {
  lines: FeeLine[];
  total: number;
  pctOfSell: number;
  tier: ShippingTier;
  newSeller: boolean;
}

/**
 * commission = 14.17% x sell (normal rounding; 0% in the first 120 days; electronics capped at S$60)
 * transaction fee = 3.27% x (sell + S$1.99 buyer shipping), rounded up to the cent
 * seller shipping = by weight tier (S$2.30 under 1 kg)
 */
export function shopeeFees(sell: number, opts: { tier?: ShippingTier; newSeller?: boolean; electronicsCap?: boolean } = {}): ShopeeFees {
  const f = SHOPEE_SG_FEES;
  const tier = f.sellerShipping.find((t) => t.tier === opts.tier) || f.sellerShipping[0];
  const pct = opts.newSeller ? f.newSellerCommissionPct : f.commissionPct;
  let commission = round2((sell * pct) / 100);
  if (opts.electronicsCap && commission > f.commissionCapSgd) commission = f.commissionCapSgd;
  const transaction = ceilCent(((sell + f.buyerShippingSgd) * f.transactionFeePct) / 100);
  const lines: FeeLine[] = [
    {
      key: "commission",
      label: "Shopee commission",
      rate: opts.newSeller ? `0% (first ${f.newSellerDays} days)` : `${f.commissionPct}%`,
      amount: commission,
      url: f.sources.fees,
      note: opts.newSeller ? null : `0% for a new seller's first ${f.newSellerDays} days.`,
    },
    {
      key: "transaction",
      label: "Transaction fee",
      rate: `${f.transactionFeePct}% of price + S$${f.buyerShippingSgd.toFixed(2)} buyer shipping`,
      amount: transaction,
      url: f.sources.fees,
      note: null,
    },
    {
      key: "shipping",
      label: "Seller-paid shipping (SPX)",
      rate: tier.tier,
      amount: tier.sgd,
      url: f.sources.shipping,
      note: "Weight tier is an estimate until you weigh a sample.",
    },
  ];
  const total = round2(lines.reduce((a, l) => a + l.amount, 0));
  return { lines, total, pctOfSell: sell > 0 ? round2((total / sell) * 100) : 0, tier: tier.tier, newSeller: Boolean(opts.newSeller) };
}

/** profit = sell - supplier cost - inbound shipping - packaging - Shopee fees. Margin % = profit / sell x 100. */
export function profitAfterFees(m: { sell: number; cost: number; inbound: number; packaging: number }, fees: ShopeeFees): { profit: number; marginPct: number } {
  const profit = round2(m.sell - m.cost - m.inbound - m.packaging - fees.total);
  return { profit, marginPct: m.sell > 0 ? Math.round((profit / m.sell) * 1000) / 10 : 0 };
}
