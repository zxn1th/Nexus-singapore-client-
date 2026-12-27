import assert from "node:assert/strict";
import {
  REGIONS_CATALOG,
  TIMEZONES_CATALOG,
  CURRENCIES_CATALOG,
  LOCALES_CATALOG,
  getDefaultsForRegion,
} from "../lib/config/regions.ts";
import { settingsSchema } from "../lib/auth/validation.ts";
import { createWorkspaceSchema, isValidTimezone } from "../lib/workspaces/validation.ts";
import { formatCurrency, formatTime, formatDate } from "../lib/auth/format.ts";

console.log("=========================================");
console.log("NEXUS: PAN-ASIA REGIONAL READINESS SUITE");
console.log("=========================================");

// 1. Verify every region has a valid IANA timezone and ISO codes
console.log("[TEST 1] Verifying REGIONS_CATALOG integrity...");
assert(REGIONS_CATALOG.length >= 30, `Expected at least 30 regions, got ${REGIONS_CATALOG.length}`);

for (const region of REGIONS_CATALOG) {
  assert(region.code.length === 2, `Region code ${region.code} must be 2 letters`);
  assert(isValidTimezone(region.defaultTimezone), `Invalid timezone ${region.defaultTimezone} in region ${region.code}`);
  assert(region.defaultCurrency.length === 3, `Currency ${region.defaultCurrency} must be 3 letters`);
  assert(region.defaultLocale.length >= 2, `Locale ${region.defaultLocale} must be at least 2 letters`);
}
console.log(`  ✓ All ${REGIONS_CATALOG.length} regions passed ISO and IANA validation.`);

// 2. Verify all timezones are valid IANA timezones with Intl
console.log("[TEST 2] Verifying TIMEZONES_CATALOG with native Intl...");
assert(TIMEZONES_CATALOG.length >= 25, `Expected at least 25 timezones, got ${TIMEZONES_CATALOG.length}`);

for (const tz of TIMEZONES_CATALOG) {
  assert.doesNotThrow(() => {
    new Intl.DateTimeFormat("en-US", { timeZone: tz.value });
  }, `Timezone ${tz.value} failed native Intl formatting`);
}
console.log(`  ✓ All ${TIMEZONES_CATALOG.length} Asian and global timezones verified with Intl engine.`);

// 3. Verify settingsSchema validates Asian user profile settings
console.log("[TEST 3] Verifying settingsSchema acceptance of Asian configurations...");
const testCases = [
  { region: "JP", timezone: "Asia/Tokyo", currency: "JPY", locale: "ja-JP" },
  { region: "IN", timezone: "Asia/Kolkata", currency: "INR", locale: "en-IN" },
  { region: "MY", timezone: "Asia/Kuala_Lumpur", currency: "MYR", locale: "en-MY" },
  { region: "AE", timezone: "Asia/Dubai", currency: "AED", locale: "ar-AE" },
  { region: "TH", timezone: "Asia/Bangkok", currency: "THB", locale: "th-TH" },
  { region: "ID", timezone: "Asia/Jakarta", currency: "IDR", locale: "id-ID" },
  { region: "KR", timezone: "Asia/Seoul", currency: "KRW", locale: "ko-KR" },
  { region: "CN", timezone: "Asia/Shanghai", currency: "CNY", locale: "zh-CN" },
  { region: "SG", timezone: "Asia/Singapore", currency: "SGD", locale: "en-SG" },
];

for (const tc of testCases) {
  const parsed = settingsSchema.safeParse(tc);
  assert.equal(parsed.success, true, `Failed to parse valid Asian settings for ${tc.region}: ${JSON.stringify(parsed.error?.errors)}`);
}

// Invalid timezone should fail
const invalidTz = settingsSchema.safeParse({ timezone: "Not/Real_Zone" });
assert.equal(invalidTz.success, false, "Invalid timezone should fail validation");

// Invalid region should fail
const invalidRegion = settingsSchema.safeParse({ region: "TOOLONG" });
assert.equal(invalidRegion.success, false, "Invalid region code should fail validation");
console.log("  ✓ settingsSchema correctly handles Asian regions, currencies, locales, and rejects malformed values.");

// 4. Verify createWorkspaceSchema creates workspaces across Asia
console.log("[TEST 4] Verifying createWorkspaceSchema with Asian enterprise inputs...");
for (const tc of testCases) {
  const wsInput = {
    name: `${tc.region} Enterprise Hub`,
    region: tc.region,
    timezone: tc.timezone,
    currency: tc.currency,
    locale: tc.locale,
  };
  const parsed = createWorkspaceSchema.safeParse(wsInput);
  assert.equal(parsed.success, true, `createWorkspaceSchema failed for ${tc.region}`);
  assert.equal(parsed.data.timezone, tc.timezone);
  assert.equal(parsed.data.currency, tc.currency);
}
console.log("  ✓ createWorkspaceSchema verified for Asian multi-tenant workspaces.");

// 5. Verify getDefaultsForRegion fallback and accuracy
console.log("[TEST 5] Verifying getDefaultsForRegion...");
assert.deepEqual(getDefaultsForRegion("JP"), {
  timezone: "Asia/Tokyo",
  currency: "JPY",
  locale: "ja-JP",
});
assert.deepEqual(getDefaultsForRegion("AE"), {
  timezone: "Asia/Dubai",
  currency: "AED",
  locale: "ar-AE",
});
assert.deepEqual(getDefaultsForRegion("UNKNOWN"), {
  timezone: "Asia/Singapore",
  currency: "SGD",
  locale: "en-SG",
});
console.log("  ✓ getDefaultsForRegion behaves deterministically with safe Singapore fallback.");

// 6. Test runtime formatting
console.log("[TEST 6] Testing date/time/currency formatting across Asian configurations...");
const sampleDate = new Date("2026-10-23T12:00:00Z");

const tokyoFormatted = formatTime(sampleDate, {
  locale: "ja-JP",
  region: "JP",
  timezone: "Asia/Tokyo",
  currency: "JPY",
  timeFormat: "24h",
  dateFormat: "YYYY-MM-DD",
  reduceMotion: false,
  neuralAnimationLevel: "FULL",
  soundEnabled: false,
  emailNotifications: true,
  approvalNotifications: true,
  taskNotifications: true,
});
assert(tokyoFormatted.includes("21:00"), `Expected 21:00 Tokyo time (UTC+9), got ${tokyoFormatted}`);

const sgdFormatted = formatCurrency(1250.5, {
  locale: "en-SG",
  region: "SG",
  timezone: "Asia/Singapore",
  currency: "SGD",
  timeFormat: "24h",
  dateFormat: "DD MMM YYYY",
  reduceMotion: false,
  neuralAnimationLevel: "FULL",
  soundEnabled: false,
  emailNotifications: true,
  approvalNotifications: true,
  taskNotifications: true,
});
assert(sgdFormatted.includes("S$") && sgdFormatted.includes("1,250.50"), `Expected S$1,250.50, got ${sgdFormatted}`);

console.log("  ✓ Runtime temporal and currency engines properly format across Asian locales.");
console.log("\nALL PAN-ASIA READINESS VERIFICATIONS PASSED SUCCESSFULLY!");
