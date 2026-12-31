import { prisma } from "../../prisma";

export async function forecast(workspaceId: string, date: string, opening: number, costs: number) {
  const start = Date.parse(date + "T00:00:00Z");
  const week = 7 * 86400000;
  const day = (n: number) => new Date(start + week * n).toISOString().slice(0, 10);
  const invoices = await prisma.invoice.findMany({
    where: { workspaceId, status: "UNPAID", dueOn: { gte: date, lt: day(13) } },
    select: { total: true, dueOn: true },
  });
  const income = Array<number>(13).fill(0);
  for (const row of invoices) {
    const index = Math.floor((Date.parse(row.dueOn) - start) / week);
    if (!Number.isInteger(index) || index < 0 || index >= 13) throw Error("Invalid invoice date");
    income[index] += Math.round(row.total * 100);
  }
  const money = (cents: number) => (cents / 100).toFixed(2);
  let balance = Math.round(opening * 100);
  const spend = Math.round(costs * 100);
  const rows = income.map((amount, i) => {
    balance += amount - spend;
    return [day(i), money(amount), money(spend), money(balance), balance < 0 ? "Shortfall" : ""].join("  ");
  });
  return ["13-week scenario in SGD", "Assumes invoices are paid on time. Excludes overdue bills and unrecorded flows.",
    "Opening cash " + money(Math.round(opening * 100)), "Week of · Due in · Costs · Closing cash", ...rows].join("\n");
}
