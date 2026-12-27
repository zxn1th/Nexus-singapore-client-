import { z } from "zod";

export const SUPPORTED_REGIONS = [
  "SG", "MY", "ID", "TH", "VN", "PH", "BN", "KH", "LA", "MM",
  "JP", "KR", "CN", "HK", "TW", "MO", "MN",
  "IN", "BD", "PK", "LK", "NP", "MV",
  "AE", "SA", "QA", "KW", "BH", "OM", "TR", "IL",
  "KZ", "UZ",
  "US", "GB", "AU", "EU",
] as const;

export const SUPPORTED_CURRENCIES = [
  "SGD", "JPY", "INR", "CNY", "HKD", "TWD", "KRW",
  "MYR", "IDR", "THB", "PHP", "VND", "AED", "SAR", "QAR",
  "BDT", "PKR", "LKR", "KZT",
  "USD", "EUR", "GBP", "AUD",
] as const;

export const isValidTimezone = (tz: string): boolean => {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workspace name is required.")
    .max(100, "Workspace name must be at most 100 characters."),
  description: z
    .string()
    .trim()
    .max(500, "Description must be at most 500 characters.")
    .optional()
    .or(z.literal("")),
  region: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .default("SG")
    .refine(r => /^[A-Z]{2}$/.test(r), "Region must be a standard 2-letter ISO country code."),
  timezone: z
    .string()
    .trim()
    .default("Asia/Singapore")
    .refine(isValidTimezone, "Invalid IANA timezone identifier."),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .length(3, "Currency must be a 3-letter ISO 4217 code.")
    .default("SGD"),
  locale: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .default("en-SG"),
  icon: z
    .string()
    .trim()
    .max(50)
    .optional(),
});

export const updateWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workspace name cannot be empty.")
    .max(100, "Workspace name must be at most 100 characters.")
    .optional(),
  description: z
    .string()
    .trim()
    .max(500, "Description must be at most 500 characters.")
    .optional()
    .nullable(),
  region: z
    .string()
    .trim()
    .refine(r => /^[A-Z]{2}$/.test(r), "Region must be a standard 2-letter ISO country code.")
    .optional(),
  timezone: z
    .string()
    .trim()
    .refine(isValidTimezone, "Invalid IANA timezone identifier.")
    .optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .length(3, "Currency must be a 3-letter ISO 4217 code.")
    .optional(),
  locale: z
    .string()
    .trim()
    .min(2)
    .max(10)
    .optional(),
  icon: z
    .string()
    .trim()
    .max(50)
    .optional()
    .nullable(),
});

export const updateWorkspaceSettingsSchema = z.object({
  locale: z.string().trim().min(2).max(10).optional(),
  region: z.string().trim().length(2).optional(),
  timezone: z.string().trim().refine(isValidTimezone, "Invalid IANA timezone identifier.").optional(),
  currency: z.string().trim().toUpperCase().length(3).optional(),
  weekStartsOn: z.number().int().min(0).max(6).optional(),
  dateFormat: z.string().trim().min(3).max(30).optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(),
  defaultApprovalMode: z.string().trim().min(2).max(50).optional(),
});
