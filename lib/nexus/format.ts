import { formatCurrency } from "../auth/format";
// Demo supplier records are denominated in SGD; no exchange rate is assumed.
export const money = (amount: number) => formatCurrency(amount, undefined, "SGD");
export { formatTime as localTime, formatDate as localDate, greeting } from "../auth/format";
