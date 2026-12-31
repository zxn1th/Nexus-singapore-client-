/** Keep the decimal digits separate from the scale, including scientific notation. */
function decimal(value: number) {
  const [digits, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = digits.split(".");
  return { units: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

/** Round every positive line half up to cents, before summing the invoice. */
export function invoiceLineCents(quantity: number, unitPrice: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice) || quantity <= 0 || unitPrice <= 0) return 0;
  const qty = decimal(quantity);
  const price = decimal(unitPrice);
  const product = qty.units * price.units;
  const scale = qty.scale + price.scale - 2;
  const factor = BigInt("1" + "0".repeat(Math.abs(scale)));
  return Number(scale > 0 ? (product + factor / BigInt(2)) / factor : product * factor);
}

export function invoiceTotal(items: { quantity: number; unitPrice: number }[]): number {
  return items.reduce((sum, item) => sum + invoiceLineCents(item.quantity, item.unitPrice), 0) / 100;
}
