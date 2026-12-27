/**
 * Link builders for the handoff connectors (food delivery, rides, groceries,
 * maps). NEXUS never orders, books or pays: every link opens the provider's
 * own app or site, where the user signs in, checks the price and pays.
 * Pure functions, no network calls.
 */

const MAX_TEXT_LENGTH = 200;
// C0 controls, DEL, zero-width and bidi override characters.
const CONTROL_CHARS = /[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g;

const COUNTRY_NAMES: Record<string, string> = {
  SINGAPORE: "SG",
  MALAYSIA: "MY",
  THAILAND: "TH",
  VIETNAM: "VN",
  "VIET NAM": "VN",
  INDONESIA: "ID",
  PHILIPPINES: "PH",
  UK: "GB",
  "UNITED KINGDOM": "GB",
  ENGLAND: "GB",
  BRITAIN: "GB",
  "GREAT BRITAIN": "GB",
  USA: "US",
  "UNITED STATES": "US",
  AUSTRALIA: "AU",
  JAPAN: "JP",
  INDIA: "IN",
};

export interface HandoffLink {
  provider: string;
  url: string;
  howToUse: string;
}

export function cleanText(value: unknown, field: string): string {
  const text = optionalText(value);
  if (!text) throw new Error(`${field} is required.`);
  return text;
}

export function optionalText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_TEXT_LENGTH) : undefined;
}

/** Two-letter country code; defaults to SG only when no country is given. */
export function normaliseCountry(value: unknown): string {
  const text = optionalText(value)?.toUpperCase();
  if (!text) return "SG";
  const code = COUNTRY_NAMES[text] ?? text;
  if (!/^[A-Z]{2}$/.test(code)) throw new Error(`country must be a two-letter code such as SG, MY or GB (got "${text}").`);
  return code;
}

const enc = encodeURIComponent;

export type TravelMode = "transit" | "driving" | "walking";

export function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${enc(query)}`;
}

export function googleMapsDirectionsUrl(destination: string, origin: string | undefined, mode: TravelMode): string {
  const from = origin ? `&origin=${enc(origin)}` : "";
  return `https://www.google.com/maps/dir/?api=1${from}&destination=${enc(destination)}&travelmode=${mode}`;
}

export function citymapperUrl(destination: string, origin?: string): string {
  const from = origin ? `&startaddr=${enc(origin)}` : "";
  return `https://citymapper.com/directions?endaddr=${enc(destination)}${from}`;
}

const MCDONALDS = /mc ?donald|mcspicy|mcdelivery|big mac|mcflurry|mcchicken|mcnugget|mcmuffin|\bmaccas?\b|\bmac\b/i;
const NOT_MCDONALDS = /macaroni|mac ?(and|&|n'?) ?cheese|macbook/i;

export function isMcDonaldsOrder(query: string): boolean {
  return MCDONALDS.test(query) && !NOT_MCDONALDS.test(query);
}

export function foodDeliveryLinks(query: string, area: string | undefined, country: string): HandoffLink[] {
  const nearby = area ? `${query} near ${area}` : query;
  const mapsLink: HandoffLink = {
    provider: "Google Maps",
    url: googleMapsSearchUrl(nearby),
    howToUse: "Nearby outlets with opening hours, for pickup or calling the store.",
  };
  if (country !== "SG") return [mapsLink];

  const links: HandoffLink[] = [
    {
      provider: "GrabFood",
      url: `https://food.grab.com/sg/en/restaurants?search=${enc(query)}`,
      howToUse: "Opens GrabFood search results. Set the delivery address, pick the outlet and pay in Grab.",
    },
    {
      provider: "foodpanda",
      url: "https://www.foodpanda.sg/",
      howToUse: `Open foodpanda, set the delivery address and search for "${query}".`,
    },
    {
      provider: "Deliveroo",
      url: "https://deliveroo.com.sg/",
      howToUse: `Open Deliveroo, enter the delivery address and search for "${query}".`,
    },
  ];
  if (isMcDonaldsOrder(query)) {
    links.unshift({
      provider: "McDelivery",
      url: "https://www.mcdonalds.com.sg/mcdelivery/",
      howToUse: "McDonald's own delivery site and app. Menu items depend on the time of day.",
    });
  }
  return [...links, mapsLink];
}

const GRAB_COUNTRIES: Record<string, string> = { SG: "sg", MY: "my", TH: "th", VN: "vn", ID: "id", PH: "ph" };

export function rideLinks(destination: string, pickup: string | undefined, country: string): HandoffLink[] {
  const links: HandoffLink[] = [];
  const grabCountry = GRAB_COUNTRIES[country];
  if (grabCountry) {
    links.push({
      provider: "Grab",
      url: `https://www.grab.com/${grabCountry}/transport/`,
      howToUse: `Open the Grab app and set the drop-off to "${destination}". The app shows the fare before you confirm.`,
    });
  }
  if (country === "SG") {
    links.push({
      provider: "Gojek",
      url: "https://www.gojek.com/sg/",
      howToUse: `Open the Gojek app and set the drop-off to "${destination}". The app shows the fare before you confirm.`,
    });
  }
  if (!grabCountry) {
    links.push({
      provider: "Uber",
      url: `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=${enc(destination)}`,
      howToUse: "Opens Uber with the drop-off filled in. The app shows the fare before you confirm.",
    });
  }
  links.push({
    provider: "Google Maps",
    url: googleMapsDirectionsUrl(destination, pickup, "driving"),
    howToUse: "Driving route and travel time, to sanity-check the ride.",
  });
  return links;
}

export function groceryLinks(items: string[], country: string): HandoffLink[] {
  if (country !== "SG") {
    return [
      {
        provider: "Google Maps",
        url: googleMapsSearchUrl("supermarket"),
        howToUse: "Supermarkets near you. Online grocery links are only set up for Singapore so far.",
      },
    ];
  }
  return items.flatMap((item) => [
    {
      provider: "FairPrice",
      url: `https://www.fairprice.com.sg/search?query=${enc(item)}`,
      howToUse: `FairPrice search results for "${item}". Add to cart and check out in FairPrice.`,
    },
    {
      provider: "Amazon.sg",
      url: `https://www.amazon.sg/s?k=${enc(item)}`,
      howToUse: `Amazon.sg search results for "${item}".`,
    },
  ]);
}
