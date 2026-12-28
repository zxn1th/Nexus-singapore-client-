import { z } from "zod";
import {
  NexusConnector,
  ConnectorToolDefinition,
  ConnectorExecutionContext,
  ConnectorToolResult,
  ConnectorConnectionTestResult,
} from "../../core/types";
import { connectorFetch, ConnectorHttpError } from "../../core/http-client";
import { errorMessage } from "@/lib/error-message";
import { errorNumber, errorString } from "@/lib/error-details";

export class WeatherConnector implements NexusConnector {
  readonly key = "public_weather";
  readonly name = "Global Weather Intelligence";
  readonly category = "PUBLIC_DATA" as const;
  readonly authType = "NO_AUTH" as const;
  readonly status = "ACTIVE" as const;
  readonly description =
    "Verified real-time meteorological conditions and multi-day forecasts powered by Open-Meteo. Default centered on Singapore.";
  readonly docsUrl = "https://open-meteo.com/en/docs";
  readonly iconKey = "weather";
  readonly supportsWebhooks = false;

  private static FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
  private static GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";

  // Singapore reference coordinates
  private static DEFAULT_LAT = 1.3521;
  private static DEFAULT_LON = 103.8198;

  async testConnection(): Promise<ConnectorConnectionTestResult> {
    const startTime = Date.now();
    try {
      const url = `${WeatherConnector.FORECAST_URL}?latitude=${WeatherConnector.DEFAULT_LAT}&longitude=${WeatherConnector.DEFAULT_LON}&current_weather=true`;
      const res = await connectorFetch(url);

      if (!res.ok) {
        return {
          success: false,
          status: "ERROR",
          latencyMs: Date.now() - startTime,
          error: `Weather API returned HTTP ${res.status}`,
        };
      }

      const data: { current_weather?: { temperature?: number } } = await res.json();
      return {
        success: true,
        status: "CONNECTED",
        accountIdentifier: "Open-Meteo Verified Service",
        latencyMs: Date.now() - startTime,
        message: `Verified live weather telemetry (Singapore: ${data.current_weather?.temperature}°C).`,
      };
    } catch (err) {
      return {
        success: false,
        status: "ERROR",
        latencyMs: Date.now() - startTime,
        error: errorMessage(err, ""),
      };
    }
  }

  listTools(): ConnectorToolDefinition[] {
    return [
      {
        key: "weather.current",
        name: "Get Current Weather",
        description:
          "Retrieve real-time ambient temperature, humidity, wind speed, and weather condition description. Defaults to Singapore.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          city: z.string().optional().describe("City name to geocode (e.g. 'Singapore', 'Tokyo', 'London')"),
          latitude: z.number().optional().describe("Specific latitude (e.g. 1.3521)"),
          longitude: z.number().optional().describe("Specific longitude (e.g. 103.8198)"),
        }),
      },
      {
        key: "weather.forecast",
        name: "Get 7-Day Forecast",
        description:
          "Retrieve 7-day daily weather forecast with minimum/maximum temperatures and precipitation sums.",
        actionClass: "READ_EXTERNAL",
        riskLevel: "LOW",
        requiredScopes: [],
        inputSchema: z.object({
          city: z.string().optional().describe("City name to geocode"),
          latitude: z.number().optional(),
          longitude: z.number().optional(),
          days: z.number().int().min(1).max(14).default(7),
        }),
      },
    ];
  }

  private async resolveCoordinates(input: Record<string, unknown>): Promise<{ lat: number; lon: number; locationName: string }> {
    if (typeof input.latitude === "number" && typeof input.longitude === "number") {
      return {
        lat: input.latitude,
        lon: input.longitude,
        locationName: `Coordinates (${input.latitude}, ${input.longitude})`,
      };
    }

    if (typeof input.city === "string" && input.city.trim().length > 0) {
      const geoUrl = `${WeatherConnector.GEOCODING_URL}?name=${encodeURIComponent(
        input.city.trim()
      )}&count=1&language=en&format=json`;

      const res = await connectorFetch(geoUrl);
      if (res.ok) {
        const data: { results?: { latitude: number; longitude: number; name: string; country?: string }[] } = await res.json();
        if (data.results && data.results.length > 0) {
          const top = data.results[0];
          return {
            lat: top.latitude,
            lon: top.longitude,
            locationName: `${top.name}, ${top.country || ""}`,
          };
        }
      }
    }

    // Default to Singapore
    return {
      lat: WeatherConnector.DEFAULT_LAT,
      lon: WeatherConnector.DEFAULT_LON,
      locationName: "Singapore (Republic of Singapore)",
    };
  }

  async executeTool(
    toolKey: string,
    _context: ConnectorExecutionContext,
    input: Record<string, unknown>
  ): Promise<ConnectorToolResult> {
    try {
      const coords = await this.resolveCoordinates(input);

      switch (toolKey) {
        case "weather.current": {
          const url = `${WeatherConnector.FORECAST_URL}?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m&timezone=auto`;
          const res = await connectorFetch(url);

          if (!res.ok) throw new ConnectorHttpError(res.status, "WEATHER_API_FAILED", "Failed to get current weather.");

          const data: { current?: { temperature_2m?: number; apparent_temperature?: number; relative_humidity_2m?: number; precipitation?: number; wind_speed_10m?: number; weather_code?: number; time?: string } } = await res.json();
          const cur = data.current || {};

          return {
            success: true,
            status: "SUCCESS",
            data: {
              location: coords.locationName,
              latitude: coords.lat,
              longitude: coords.lon,
              temperatureCelsius: cur.temperature_2m,
              apparentTemperatureCelsius: cur.apparent_temperature,
              relativeHumidityPercent: cur.relative_humidity_2m,
              precipitationMm: cur.precipitation,
              windSpeedKmh: cur.wind_speed_10m,
              weatherCode: cur.weather_code,
              observedAt: cur.time,
              source: "Open-Meteo Verified Meteorological Service",
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        case "weather.forecast": {
          const days = Math.min(Number(input.days) || 7, 14);
          const url = `${WeatherConnector.FORECAST_URL}?latitude=${coords.lat}&longitude=${coords.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&forecast_days=${days}&timezone=auto`;
          const res = await connectorFetch(url);

          if (!res.ok) throw new ConnectorHttpError(res.status, "WEATHER_API_FAILED", "Failed to get forecast.");

          const data: { daily?: { time?: string[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_sum?: number[]; weather_code?: number[] } } = await res.json();
          const daily = data.daily || {};
          const forecastDays = (daily.time || []).map((dateStr: string, idx: number) => ({
            date: dateStr,
            maxTempCelsius: daily.temperature_2m_max?.[idx],
            minTempCelsius: daily.temperature_2m_min?.[idx],
            precipitationMm: daily.precipitation_sum?.[idx],
            weatherCode: daily.weather_code?.[idx],
          }));

          return {
            success: true,
            status: "SUCCESS",
            data: {
              location: coords.locationName,
              latitude: coords.lat,
              longitude: coords.lon,
              daysCount: forecastDays.length,
              forecast: forecastDays,
              source: "Open-Meteo Verified Meteorological Service",
              isUntrustedExternalData: true,
            },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
        }

        default:
          return {
            success: false,
            status: "FAILED",
            error: { code: "UNKNOWN_TOOL", message: `Tool ${toolKey} not supported by weather connector.` },
            fetchedAt: new Date().toISOString(),
            isLive: true,
          };
      }
    } catch (err) {
      return {
        success: false,
        status: "FAILED",
        error: {
          code: errorString(err, "code") || "CONNECTOR_ERROR",
          message: errorMessage(err, "Weather query error."),
          retryAfterMs: errorNumber(err, "retryAfterMs"),
        },
        fetchedAt: new Date().toISOString(),
        isLive: true,
      };
    }
  }
}
