import QRCode from "qrcode";

/**
 * PayNow QR codes (the SGQR / EMVCo merchant-presented format that Singapore bank apps scan).
 * The money goes straight from the payer's bank to the user's own PayNow (mobile number or UEN);
 * NEXUS never handles it. Each field is ID (2 digits) + length (2 digits) + value.
 */

export type PayNowProxyType = "MOBILE" | "UEN";

export interface PayNowRequest {
  proxyType: PayNowProxyType;
  /** "+6591234567" for a mobile number, or the business UEN such as "201234567A". */
  proxyValue: string;
  /** Shown in the payer's bank app. */
  merchantName: string;
  /** In SGD, up to 2 decimals. Leave out to let the payer type the amount. */
  amount?: number;
  /** The invoice number, shown to the payer and sent back with the payment. */
  reference?: string;
  /** Whether the payer may change the amount. */
  editable?: boolean;
  /** "YYYYMMDD": the QR stops working after this day. */
  expiry?: string;
}

function field(id: string, value: string): string {
  if (value.length > 99) throw new Error(`PayNow field ${id} is too long.`);
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/** CRC-16/CCITT-FALSE (polynomial 0x1021, start 0xFFFF), as SGQR requires. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (const byte of Buffer.from(text, "utf8")) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Cleans and checks a PayNow mobile number or UEN. Throws a plain message when it is not valid. */
export function normaliseProxy(type: PayNowProxyType, value: string): string {
  const raw = String(value || "").replace(/[\s-]/g, "").toUpperCase();
  if (type === "MOBILE") {
    const digits = raw.replace(/^\+?65/, "");
    if (!/^[89]\d{7}$/.test(digits)) throw new Error("Use a Singapore mobile number, 8 digits starting with 8 or 9.");
    return `+65${digits}`;
  }
  if (!/^[0-9A-Z]{9,10}$/.test(raw)) throw new Error("A UEN has 9 or 10 letters and numbers, for example 201234567A.");
  return raw;
}

/** Text allowed in the name and reference fields (letters, numbers, simple punctuation). */
function clean(text: string, max: number): string {
  return String(text || "")
    .replace(/[^A-Za-z0-9 .,&()/-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** The PayNow QR text for a payment request. */
export function payNowPayload(req: PayNowRequest): string {
  const proxy = normaliseProxy(req.proxyType, req.proxyValue);
  const name = clean(req.merchantName, 25) || "NA";
  const ref = clean(req.reference || "", 25);
  let amount: string | undefined;
  if (req.amount !== undefined) {
    if (!Number.isFinite(req.amount) || req.amount <= 0 || req.amount > 999999.99) throw new Error("The amount must be more than $0 and less than $1,000,000.");
    amount = (Math.round(req.amount * 100) / 100).toFixed(2);
  }
  if (req.expiry && !/^\d{8}$/.test(req.expiry)) throw new Error("Expiry must be YYYYMMDD.");

  const account =
    field("00", "SG.PAYNOW") +
    field("01", req.proxyType === "MOBILE" ? "0" : "2") +
    field("02", proxy) +
    field("03", req.editable === false || (req.editable === undefined && amount) ? "0" : "1") +
    (req.expiry ? field("04", req.expiry) : "");

  const body =
    field("00", "01") +
    field("01", amount ? "12" : "11") +
    field("26", account) +
    field("52", "0000") +
    field("53", "702") +
    (amount ? field("54", amount) : "") +
    field("58", "SG") +
    field("59", name) +
    field("60", "Singapore") +
    (ref ? field("62", field("01", ref)) : "");

  const withCrcId = `${body}6304`;
  return `${withCrcId}${crc16(withCrcId)}`;
}

/** The QR code as a PNG image. Black on white so every bank app scans it. */
export async function payNowPng(payload: string, size = 360): Promise<Buffer> {
  return QRCode.toBuffer(payload, { type: "png", errorCorrectionLevel: "M", margin: 2, width: size, color: { dark: "#000000", light: "#FFFFFF" } });
}

/** The QR code as an SVG, for showing on screen. */
export async function payNowSvg(payload: string): Promise<string> {
  return QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#FFFFFF" } });
}
