import { z } from "zod";
import type { NexusTool, NexusToolContext } from "../types";

export const datetimeInputSchema = z.object({
  timezone: z
    .string()
    .optional()
    .describe("IANA timezone identifier, e.g. 'Asia/Singapore', 'America/New_York', 'UTC'. Defaults to 'Asia/Singapore'."),
});

export type DatetimeInput = z.infer<typeof datetimeInputSchema>;

export const getCurrentDatetimeTool: NexusTool<DatetimeInput> = {
  key: "get_current_datetime",
  name: "Get Current Date & Time",
  description: "Returns the real server timestamp, date, time, and day in the specified or workspace timezone.",
  inputSchema: datetimeInputSchema,
  riskLevel: "LOW",
  requiredPermissions: ["READ_LOCAL"],

  async execute(_context: NexusToolContext, input: DatetimeInput) {
    let tz = input.timezone?.trim() || "Asia/Singapore";

    let formatter: Intl.DateTimeFormat;
    try {
      formatter = new Intl.DateTimeFormat("en-SG", {
        timeZone: tz,
        dateStyle: "full",
        timeStyle: "long",
      });
    } catch {
      // Keep every field consistent with the fallback timezone.
      tz = "Asia/Singapore";
      formatter = new Intl.DateTimeFormat("en-SG", {
        timeZone: tz,
        dateStyle: "full",
        timeStyle: "long",
      });
    }

    const now = new Date();
    return {
      iso: now.toISOString(),
      unix: Math.floor(now.getTime() / 1000),
      timezone: tz,
      formatted: formatter.format(now),
      dayOfWeek: new Intl.DateTimeFormat("en-SG", { timeZone: tz, weekday: "long" }).format(now),
      date: new Intl.DateTimeFormat("en-SG", { timeZone: tz, dateStyle: "medium" }).format(now),
      time: new Intl.DateTimeFormat("en-SG", { timeZone: tz, timeStyle: "medium" }).format(now),
    };
  },
};
