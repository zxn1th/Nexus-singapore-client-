import { defaultSettings, type UserSettings } from "./types";
export function formatCurrency(amount: number, settings: UserSettings = defaultSettings, currency = settings.currency) {
  const formatter = new Intl.NumberFormat(settings.locale, { style: "currency", currency, currencyDisplay: "symbol", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return formatter.formatToParts(amount).map(part => part.type === "currency" && currency === "SGD" ? "S$" : part.value).join("");
}
export function formatTime(date: string | Date, settings: UserSettings = defaultSettings) { return new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timezone, hour: "2-digit", minute: "2-digit", hour12: settings.timeFormat === "12h" }).format(new Date(date)); }
export function formatDate(date: string | Date, settings: UserSettings = defaultSettings) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date(date));
  const get = (type: string) => parts.find(p => p.type === type)?.value;
  if (settings.dateFormat === "YYYY-MM-DD") return `${get("year")}-${get("month")}-${get("day")}`;
  if (settings.dateFormat === "MM/DD/YYYY") return `${get("month")}/${get("day")}/${get("year")}`;
  return new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timezone, day: "numeric", month: "short", year: "numeric" }).format(new Date(date));
}
export const formatDateTime = (date: string | Date, settings: UserSettings = defaultSettings) => `${formatDate(date, settings)} · ${formatTime(date, settings)}`;
export function greeting(settings: UserSettings = defaultSettings, date = new Date()) { const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, hour: "2-digit", hour12: false }).format(date)); return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"; }
