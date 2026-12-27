import type { NexusSelectOption } from "@/components/nexus/ui";

export interface RegionMetadata {
  code: string;
  name: string;
  nativeName?: string;
  defaultTimezone: string;
  defaultCurrency: string;
  defaultLocale: string;
  flag?: string;
  area: "East Asia" | "Southeast Asia" | "South Asia" | "West Asia / Middle East" | "Central Asia" | "Global";
}

export const REGIONS_CATALOG: RegionMetadata[] = [
  // Southeast Asia (Anchor & Regional Core)
  { code: "SG", name: "Singapore", defaultTimezone: "Asia/Singapore", defaultCurrency: "SGD", defaultLocale: "en-SG", area: "Southeast Asia" },
  { code: "MY", name: "Malaysia", nativeName: "Malaysia", defaultTimezone: "Asia/Kuala_Lumpur", defaultCurrency: "MYR", defaultLocale: "en-MY", area: "Southeast Asia" },
  { code: "ID", name: "Indonesia", nativeName: "Indonesia", defaultTimezone: "Asia/Jakarta", defaultCurrency: "IDR", defaultLocale: "id-ID", area: "Southeast Asia" },
  { code: "TH", name: "Thailand", nativeName: "ประเทศไทย", defaultTimezone: "Asia/Bangkok", defaultCurrency: "THB", defaultLocale: "th-TH", area: "Southeast Asia" },
  { code: "VN", name: "Vietnam", nativeName: "Việt Nam", defaultTimezone: "Asia/Ho_Chi_Minh", defaultCurrency: "VND", defaultLocale: "vi-VN", area: "Southeast Asia" },
  { code: "PH", name: "Philippines", nativeName: "Pilipinas", defaultTimezone: "Asia/Manila", defaultCurrency: "PHP", defaultLocale: "en-PH", area: "Southeast Asia" },
  { code: "BN", name: "Brunei", defaultTimezone: "Asia/Brunei", defaultCurrency: "BND", defaultLocale: "en-SG", area: "Southeast Asia" },
  { code: "KH", name: "Cambodia", nativeName: "កម្ពុជា", defaultTimezone: "Asia/Phnom_Penh", defaultCurrency: "USD", defaultLocale: "en-US", area: "Southeast Asia" },
  { code: "LA", name: "Laos", nativeName: "ລາວ", defaultTimezone: "Asia/Vientiane", defaultCurrency: "USD", defaultLocale: "en-US", area: "Southeast Asia" },
  { code: "MM", name: "Myanmar", nativeName: "မြန်မာ", defaultTimezone: "Asia/Yangon", defaultCurrency: "USD", defaultLocale: "en-US", area: "Southeast Asia" },

  // East Asia
  { code: "JP", name: "Japan", nativeName: "日本", defaultTimezone: "Asia/Tokyo", defaultCurrency: "JPY", defaultLocale: "ja-JP", area: "East Asia" },
  { code: "KR", name: "South Korea", nativeName: "대한민국", defaultTimezone: "Asia/Seoul", defaultCurrency: "KRW", defaultLocale: "ko-KR", area: "East Asia" },
  { code: "CN", name: "China", nativeName: "中国", defaultTimezone: "Asia/Shanghai", defaultCurrency: "CNY", defaultLocale: "zh-CN", area: "East Asia" },
  { code: "HK", name: "Hong Kong", nativeName: "香港", defaultTimezone: "Asia/Hong_Kong", defaultCurrency: "HKD", defaultLocale: "en-HK", area: "East Asia" },
  { code: "TW", name: "Taiwan", nativeName: "台灣", defaultTimezone: "Asia/Taipei", defaultCurrency: "TWD", defaultLocale: "zh-TW", area: "East Asia" },
  { code: "MO", name: "Macau", nativeName: "澳門", defaultTimezone: "Asia/Macau", defaultCurrency: "HKD", defaultLocale: "zh-HK", area: "East Asia" },
  { code: "MN", name: "Mongolia", nativeName: "Монгол", defaultTimezone: "Asia/Ulaanbaatar", defaultCurrency: "USD", defaultLocale: "en-US", area: "East Asia" },

  // South Asia
  { code: "IN", name: "India", nativeName: "भारत", defaultTimezone: "Asia/Kolkata", defaultCurrency: "INR", defaultLocale: "en-IN", area: "South Asia" },
  { code: "BD", name: "Bangladesh", nativeName: "বাংলাদেশ", defaultTimezone: "Asia/Dhaka", defaultCurrency: "BDT", defaultLocale: "en-US", area: "South Asia" },
  { code: "PK", name: "Pakistan", nativeName: "پاکستان", defaultTimezone: "Asia/Karachi", defaultCurrency: "PKR", defaultLocale: "en-US", area: "South Asia" },
  { code: "LK", name: "Sri Lanka", nativeName: "ශ්‍රී ලංකාව", defaultTimezone: "Asia/Colombo", defaultCurrency: "LKR", defaultLocale: "en-US", area: "South Asia" },
  { code: "NP", name: "Nepal", nativeName: "नेपाल", defaultTimezone: "Asia/Kathmandu", defaultCurrency: "NPR", defaultLocale: "en-US", area: "South Asia" },
  { code: "MV", name: "Maldives", defaultTimezone: "Indian/Maldives", defaultCurrency: "USD", defaultLocale: "en-US", area: "South Asia" },

  // West Asia / Middle East
  { code: "AE", name: "United Arab Emirates", nativeName: "الإمارات", defaultTimezone: "Asia/Dubai", defaultCurrency: "AED", defaultLocale: "ar-AE", area: "West Asia / Middle East" },
  { code: "SA", name: "Saudi Arabia", nativeName: "السعودية", defaultTimezone: "Asia/Riyadh", defaultCurrency: "SAR", defaultLocale: "ar-SA", area: "West Asia / Middle East" },
  { code: "QA", name: "Qatar", nativeName: "قطر", defaultTimezone: "Asia/Qatar", defaultCurrency: "QAR", defaultLocale: "ar-QA", area: "West Asia / Middle East" },
  { code: "KW", name: "Kuwait", nativeName: "الكويت", defaultTimezone: "Asia/Kuwait", defaultCurrency: "KWD", defaultLocale: "ar-KW", area: "West Asia / Middle East" },
  { code: "BH", name: "Bahrain", nativeName: "البحرين", defaultTimezone: "Asia/Bahrain", defaultCurrency: "BHD", defaultLocale: "ar-BH", area: "West Asia / Middle East" },
  { code: "OM", name: "Oman", nativeName: "عمان", defaultTimezone: "Asia/Muscat", defaultCurrency: "OMR", defaultLocale: "ar-OM", area: "West Asia / Middle East" },
  { code: "TR", name: "Turkey", nativeName: "Türkiye", defaultTimezone: "Europe/Istanbul", defaultCurrency: "TRY", defaultLocale: "tr-TR", area: "West Asia / Middle East" },
  { code: "IL", name: "Israel", nativeName: "ישראל", defaultTimezone: "Asia/Jerusalem", defaultCurrency: "ILS", defaultLocale: "he-IL", area: "West Asia / Middle East" },

  // Central Asia
  { code: "KZ", name: "Kazakhstan", nativeName: "Қазақстан", defaultTimezone: "Asia/Almaty", defaultCurrency: "KZT", defaultLocale: "en-US", area: "Central Asia" },
  { code: "UZ", name: "Uzbekistan", nativeName: "Oʻzbekiston", defaultTimezone: "Asia/Tashkent", defaultCurrency: "USD", defaultLocale: "en-US", area: "Central Asia" },

  // Global Key Jurisdictions
  { code: "US", name: "United States", defaultTimezone: "America/New_York", defaultCurrency: "USD", defaultLocale: "en-US", area: "Global" },
  { code: "GB", name: "United Kingdom", defaultTimezone: "Europe/London", defaultCurrency: "GBP", defaultLocale: "en-GB", area: "Global" },
  { code: "AU", name: "Australia", defaultTimezone: "Australia/Sydney", defaultCurrency: "AUD", defaultLocale: "en-AU", area: "Global" },
  { code: "EU", name: "European Union", defaultTimezone: "Europe/Paris", defaultCurrency: "EUR", defaultLocale: "en-GB", area: "Global" },
];

export const REGION_OPTIONS: NexusSelectOption[] = REGIONS_CATALOG.map(r => ({
  value: r.code,
  label: `${r.name} (${r.code})${r.nativeName ? ` · ${r.nativeName}` : ""}`,
  description: `${r.area} · ${r.defaultTimezone} · ${r.defaultCurrency}`,
}));

export const REGION_CHOICE_OPTIONS: [string, string][] = REGIONS_CATALOG.map(r => [
  r.code,
  `${r.name} (${r.code})`,
]);

export interface TimezoneMetadata {
  value: string;
  label: string;
  description: string;
  group: "Southeast Asia" | "East Asia" | "South Asia" | "West Asia" | "Central Asia" | "Global";
}

export const TIMEZONES_CATALOG: TimezoneMetadata[] = [
  // Southeast Asia
  { value: "Asia/Singapore", label: "Singapore · SGT (UTC+8)", description: "Singapore, Malaysia, Brunei, Western Australia", group: "Southeast Asia" },
  { value: "Asia/Kuala_Lumpur", label: "Kuala Lumpur · MYT (UTC+8)", description: "Malaysia Standard Time", group: "Southeast Asia" },
  { value: "Asia/Jakarta", label: "Jakarta · WIB (UTC+7)", description: "Indonesia Western Standard Time", group: "Southeast Asia" },
  { value: "Asia/Makassar", label: "Makassar · WITA (UTC+8)", description: "Indonesia Central Standard Time", group: "Southeast Asia" },
  { value: "Asia/Jayapura", label: "Jayapura · WIT (UTC+9)", description: "Indonesia Eastern Standard Time", group: "Southeast Asia" },
  { value: "Asia/Bangkok", label: "Bangkok · ICT (UTC+7)", description: "Thailand, Vietnam, Cambodia, Laos", group: "Southeast Asia" },
  { value: "Asia/Ho_Chi_Minh", label: "Ho Chi Minh City · ICT (UTC+7)", description: "Vietnam Standard Time", group: "Southeast Asia" },
  { value: "Asia/Manila", label: "Manila · PHT (UTC+8)", description: "Philippine Standard Time", group: "Southeast Asia" },
  { value: "Asia/Yangon", label: "Yangon · MMT (UTC+6:30)", description: "Myanmar Standard Time", group: "Southeast Asia" },

  // East Asia
  { value: "Asia/Tokyo", label: "Tokyo · JST (UTC+9)", description: "Japan Standard Time", group: "East Asia" },
  { value: "Asia/Seoul", label: "Seoul · KST (UTC+9)", description: "Korea Standard Time", group: "East Asia" },
  { value: "Asia/Shanghai", label: "Shanghai / Beijing · CST (UTC+8)", description: "China Standard Time", group: "East Asia" },
  { value: "Asia/Hong_Kong", label: "Hong Kong · HKT (UTC+8)", description: "Hong Kong Standard Time", group: "East Asia" },
  { value: "Asia/Taipei", label: "Taipei · CST (UTC+8)", description: "Taiwan Standard Time", group: "East Asia" },
  { value: "Asia/Ulaanbaatar", label: "Ulaanbaatar · ULAT (UTC+8)", description: "Mongolia Standard Time", group: "East Asia" },

  // South Asia
  { value: "Asia/Kolkata", label: "India · IST (UTC+5:30)", description: "India Standard Time", group: "South Asia" },
  { value: "Asia/Colombo", label: "Colombo · IST (UTC+5:30)", description: "Sri Lanka Standard Time", group: "South Asia" },
  { value: "Asia/Dhaka", label: "Dhaka · BST (UTC+6)", description: "Bangladesh Standard Time", group: "South Asia" },
  { value: "Asia/Karachi", label: "Karachi · PKT (UTC+5)", description: "Pakistan Standard Time", group: "South Asia" },
  { value: "Asia/Kathmandu", label: "Kathmandu · NPT (UTC+5:45)", description: "Nepal Standard Time", group: "South Asia" },

  // West Asia / Middle East
  { value: "Asia/Dubai", label: "Dubai · GST (UTC+4)", description: "UAE, Oman Gulf Standard Time", group: "West Asia" },
  { value: "Asia/Riyadh", label: "Riyadh · AST (UTC+3)", description: "Saudi Arabia, Kuwait, Bahrain Standard Time", group: "West Asia" },
  { value: "Asia/Qatar", label: "Qatar · AST (UTC+3)", description: "Qatar Arabian Standard Time", group: "West Asia" },
  { value: "Asia/Jerusalem", label: "Jerusalem · IST (UTC+2)", description: "Israel Standard Time", group: "West Asia" },
  { value: "Europe/Istanbul", label: "Istanbul · TRT (UTC+3)", description: "Turkey Standard Time", group: "West Asia" },

  // Central Asia
  { value: "Asia/Almaty", label: "Almaty · ALMT (UTC+5)", description: "Kazakhstan Standard Time", group: "Central Asia" },
  { value: "Asia/Tashkent", label: "Tashkent · UZT (UTC+5)", description: "Uzbekistan Standard Time", group: "Central Asia" },

  // Global Anchor Points
  { value: "UTC", label: "UTC · UTC (UTC+0)", description: "Coordinated Universal Time", group: "Global" },
  { value: "Europe/London", label: "London · GMT/BST (UTC+0)", description: "British Standard Time", group: "Global" },
  { value: "Europe/Paris", label: "Paris · CET (UTC+1)", description: "Central European Time", group: "Global" },
  { value: "America/New_York", label: "New York · EST/EDT (UTC-5)", description: "Eastern Standard Time", group: "Global" },
  { value: "Australia/Sydney", label: "Sydney · AEST (UTC+10)", description: "Australian Eastern Standard Time", group: "Global" },
];

export const TIMEZONE_OPTIONS: NexusSelectOption[] = TIMEZONES_CATALOG.map(t => ({
  value: t.value,
  label: t.label,
  description: `${t.group} · ${t.description}`,
}));

export const TIMEZONE_CHOICE_OPTIONS: [string, string][] = TIMEZONES_CATALOG.map(t => [
  t.value,
  t.label,
]);

export interface CurrencyMetadata {
  code: string;
  name: string;
  symbol: string;
  description: string;
}

export const CURRENCIES_CATALOG: CurrencyMetadata[] = [
  // Major Asian Currencies
  { code: "SGD", name: "Singapore Dollar", symbol: "S$", description: "Primary regional Southeast Asian currency" },
  { code: "JPY", name: "Japanese Yen", symbol: "¥", description: "East Asian economic anchor" },
  { code: "INR", name: "Indian Rupee", symbol: "₹", description: "South Asian subcontinent standard" },
  { code: "CNY", name: "Chinese Yuan", symbol: "¥", description: "Mainland China renminbi" },
  { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$", description: "Global Asian financial center standard" },
  { code: "TWD", name: "New Taiwan Dollar", symbol: "NT$", description: "Taiwan economic standard" },
  { code: "KRW", name: "South Korean Won", symbol: "₩", description: "Korea monetary standard" },
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", description: "Malaysia monetary standard" },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp", description: "Indonesia monetary standard" },
  { code: "THB", name: "Thai Baht", symbol: "฿", description: "Thailand monetary standard" },
  { code: "PHP", name: "Philippine Peso", symbol: "₱", description: "Philippines monetary standard" },
  { code: "VND", name: "Vietnamese Dong", symbol: "₫", description: "Vietnam monetary standard" },
  { code: "AED", name: "UAE Dirham", symbol: "AED", description: "United Arab Emirates standard" },
  { code: "SAR", name: "Saudi Riyal", symbol: "SAR", description: "Saudi Arabia standard" },
  { code: "QAR", name: "Qatari Riyal", symbol: "QAR", description: "Qatar standard" },
  { code: "BDT", name: "Bangladeshi Taka", symbol: "৳", description: "Bangladesh standard" },
  { code: "PKR", name: "Pakistani Rupee", symbol: "Rs", description: "Pakistan standard" },
  { code: "LKR", name: "Sri Lankan Rupee", symbol: "Rs", description: "Sri Lanka standard" },
  { code: "KZT", name: "Kazakhstani Tenge", symbol: "₸", description: "Kazakhstan standard" },

  // Global Currencies
  { code: "USD", name: "US Dollar", symbol: "$", description: "Global reserve standard" },
  { code: "EUR", name: "Euro", symbol: "€", description: "European monetary unit" },
  { code: "GBP", name: "British Pound", symbol: "£", description: "Sterling currency" },
  { code: "AUD", name: "Australian Dollar", symbol: "A$", description: "Oceania dollar" },
];

export const CURRENCY_OPTIONS: NexusSelectOption[] = CURRENCIES_CATALOG.map(c => ({
  value: c.code,
  label: `${c.code} (${c.symbol}) · ${c.name}`,
  description: c.description,
}));

export const CURRENCY_CHOICE_OPTIONS: [string, string][] = CURRENCIES_CATALOG.map(c => [
  c.code,
  `${c.name} · ${c.symbol}`,
]);

export interface LocaleMetadata {
  code: string;
  label: string;
  description: string;
}

export const LOCALES_CATALOG: LocaleMetadata[] = [
  { code: "en-SG", label: "en-SG · English (Singapore)", description: "Singapore standard" },
  { code: "en-IN", label: "en-IN · English (India)", description: "India standard" },
  { code: "en-MY", label: "en-MY · English (Malaysia)", description: "Malaysia standard" },
  { code: "en-PH", label: "en-PH · English (Philippines)", description: "Philippines standard" },
  { code: "en-HK", label: "en-HK · English (Hong Kong)", description: "Hong Kong standard" },
  { code: "ja-JP", label: "ja-JP · 日本語 (Japan)", description: "Japanese language" },
  { code: "ko-KR", label: "ko-KR · 한국어 (South Korea)", description: "Korean language" },
  { code: "zh-CN", label: "zh-CN · 简体中文 (China)", description: "Simplified Chinese" },
  { code: "zh-TW", label: "zh-TW · 繁體中文 (Taiwan)", description: "Traditional Chinese" },
  { code: "zh-HK", label: "zh-HK · 繁體中文 (Hong Kong)", description: "Traditional Chinese (HK)" },
  { code: "id-ID", label: "id-ID · Bahasa Indonesia", description: "Indonesian language" },
  { code: "th-TH", label: "th-TH · ไทย (Thailand)", description: "Thai language" },
  { code: "vi-VN", label: "vi-VN · Tiếng Việt (Vietnam)", description: "Vietnamese language" },
  { code: "ar-AE", label: "ar-AE · العربية (UAE)", description: "Arabic (UAE)" },
  { code: "ar-SA", label: "ar-SA · العربية (Saudi Arabia)", description: "Arabic (Saudi Arabia)" },
  { code: "en-US", label: "en-US · English (United States)", description: "US standard" },
  { code: "en-GB", label: "en-GB · English (United Kingdom)", description: "UK standard" },
  { code: "en-AU", label: "en-AU · English (Australia)", description: "Australia standard" },
];

export const LOCALE_OPTIONS: NexusSelectOption[] = LOCALES_CATALOG.map(l => ({
  value: l.code,
  label: l.label,
  description: l.description,
}));

export const LOCALE_CHOICE_OPTIONS: [string, string][] = LOCALES_CATALOG.map(l => [
  l.code,
  l.label,
]);

/**
 * Returns canonical regional defaults for any country code.
 * Falls back gracefully to Singapore defaults if unspecified.
 */
export function getDefaultsForRegion(regionCode: string): {
  timezone: string;
  currency: string;
  locale: string;
} {
  const normalized = regionCode.trim().toUpperCase();
  const found = REGIONS_CATALOG.find(r => r.code === normalized);
  if (found) {
    return {
      timezone: found.defaultTimezone,
      currency: found.defaultCurrency,
      locale: found.defaultLocale,
    };
  }
  return {
    timezone: "Asia/Singapore",
    currency: "SGD",
    locale: "en-SG",
  };
}
