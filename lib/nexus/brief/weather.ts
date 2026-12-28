import { connectorFetch } from "../connectors/core/http-client";

/**
 * Today's weather for the morning brief: Singapore, from Open-Meteo (free, no key, the same
 * service as the Weather connector). One short line plus a rain line when rain is likely.
 */

export interface WeatherToday {
  minC: number;
  maxC: number;
  /** Highest chance of rain in any hour today, 0-100. */
  rainChance: number;
  /** Total rain expected today, in mm. */
  rainMm: number;
  /** WMO weather code for the day. */
  code: number;
  /** Hours (Singapore, 0-23) when the chance of rain is 50% or more. */
  wetHours: number[];
}

const SINGAPORE = { lat: 1.3521, lon: 103.8198 };
const RAIN_LIKELY = 50;

const CODE_WORDS: Array<[number[], string]> = [
  [[0], "Clear"],
  [[1, 2], "Partly cloudy"],
  [[3], "Cloudy"],
  [[45, 48], "Foggy or hazy"],
  [[51, 53, 55, 56, 57], "Light drizzle"],
  [[61, 63, 66, 80, 81], "Showers"],
  [[65, 67, 82], "Heavy rain"],
  [[95, 96, 99], "Thunderstorms"],
];

export function describeCode(code: number): string {
  return CODE_WORDS.find(([codes]) => codes.includes(code))?.[1] ?? "Mixed weather";
}

/** "2pm" style, for hours 0-23. */
function hourText(h: number): string {
  const ampm = h < 12 ? "am" : "pm";
  const twelve = h % 12 === 0 ? 12 : h % 12;
  return `${twelve}${ampm}`;
}

/** Joins wet hours into ranges, e.g. [14,15,16,20] -> "2pm to 5pm and around 8pm". */
export function wetPeriods(hours: number[]): string {
  const sorted = [...new Set(hours)].filter((h) => h >= 6 && h <= 22).sort((a, b) => a - b);
  const ranges: Array<[number, number]> = [];
  for (const h of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && h === last[1] + 1) last[1] = h;
    else ranges.push([h, h]);
  }
  const parts = ranges.slice(0, 3).map(([a, b]) => (a === b ? `around ${hourText(a)}` : `${hourText(a)} to ${hourText(b + 1)}`));
  return parts.length <= 1 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The brief lines for today's weather. */
export function weatherLines(w: WeatherToday): string[] {
  const lines = [`${describeCode(w.code)}, ${Math.round(w.minC)} to ${Math.round(w.maxC)}°C. Chance of rain ${Math.round(w.rainChance)}%.`];
  if (w.rainChance >= RAIN_LIKELY) {
    const when = wetPeriods(w.wetHours);
    lines.push(`Rain likely${when ? ` ${when}` : ""}. Bring an umbrella.`);
  }
  return lines;
}

/** Today's Singapore weather from Open-Meteo. Throws when the service does not answer. */
export async function fetchWeatherToday(date: string): Promise<WeatherToday> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${SINGAPORE.lat}&longitude=${SINGAPORE.lon}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code` +
    `&hourly=precipitation_probability&timezone=Asia%2FSingapore&start_date=${date}&end_date=${date}`;
  const res = await connectorFetch(url, { timeoutMs: 10000, maxRetries: 1 });
  if (!res.ok) throw new Error(`The weather service answered HTTP ${res.status}.`);
  const data: {
    daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: number[]; precipitation_sum?: number[]; weather_code?: number[] };
    hourly?: { time?: string[]; precipitation_probability?: number[] };
  } = await res.json();
  const d = data?.daily ?? {};
  const maxC = Number(d.temperature_2m_max?.[0]);
  const minC = Number(d.temperature_2m_min?.[0]);
  if (!Number.isFinite(maxC) || !Number.isFinite(minC)) throw new Error("The weather service sent no forecast for today.");
  const times: string[] = data?.hourly?.time ?? [];
  const probs: number[] = data?.hourly?.precipitation_probability ?? [];
  const wetHours = times.map((t, i) => (Number(probs[i]) >= RAIN_LIKELY ? Number(t.slice(11, 13)) : -1)).filter((h) => h >= 0);
  return {
    minC,
    maxC,
    rainChance: Number(d.precipitation_probability_max?.[0]) || 0,
    rainMm: Number(d.precipitation_sum?.[0]) || 0,
    code: Number(d.weather_code?.[0]) || 0,
    wetHours,
  };
}
