import { z } from "zod";
const name = z.string().trim().max(80);
export const profileSchema = z.object({ displayName: name.min(1).optional(), firstName: name.optional(), lastName: name.optional() }).strict().refine(v => Object.keys(v).length > 0);
export const settingsSchema = z.object({
  locale: z.string().trim().min(2).max(10).optional(),
  region: z.string().trim().toUpperCase().refine(r => /^[A-Z]{2}$/.test(r), "Region must be a 2-letter ISO country code.").optional(),
  timezone: z.string().max(100).refine(v => { try { new Intl.DateTimeFormat("en", { timeZone: v }); return v.includes("/") || v === "UTC"; } catch { return false; } }).optional(),
  currency: z.string().trim().toUpperCase().refine(c => /^[A-Z]{3}$/.test(c), "Currency must be a 3-letter ISO currency code.").optional(),
  timeFormat: z.enum(["12h", "24h"]).optional(), dateFormat: z.enum(["DD MMM YYYY", "YYYY-MM-DD", "MM/DD/YYYY"]).optional(),
  reduceMotion: z.boolean().optional(), neuralAnimationLevel: z.enum(["FULL", "BALANCED", "MINIMAL"]).optional(),
  soundEnabled: z.boolean().optional(), emailNotifications: z.boolean().optional(), approvalNotifications: z.boolean().optional(), taskNotifications: z.boolean().optional(),
}).strict().refine(v => Object.keys(v).length > 0);
export const sessionSchema = z.object({ idToken: z.string().min(1).max(16384) }).strict();
