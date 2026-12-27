/**
 * Travel booking links (Agoda, Booking.com, Trip.com, Klook). Plain links to the partner's
 * own search page; when NEXUS has an affiliate id for a partner (set by the operator in the
 * environment, never typed by users), the link carries it and is labelled as an affiliate
 * link. Nothing is booked or paid here: the user finishes on the partner's site.
 *
 * Ids come from the environment so no code change is needed when a programme approves:
 *   NEXUS_CJ_PID                 CJ publisher id (Agoda Global, Booking.com APAC run through CJ)
 *   NEXUS_CJ_AGODA_LINK_ID       CJ link id for Agoda Global (from CJ > Links after approval)
 *   NEXUS_CJ_BOOKING_LINK_ID     CJ link id for Booking.com APAC
 *   NEXUS_TRIP_ALLIANCE_ID       Trip.com Allianceid
 *   NEXUS_TRIP_SID               Trip.com SID
 *   NEXUS_INVOLVE_AFF_ID         Involve Asia publisher id (Klook)
 *   NEXUS_INVOLVE_KLOOK_OFFER_ID Involve Asia offer id for Klook
 */

export interface TravelLink {
  provider: string;
  url: string;
  howToUse: string;
  /** True when the link carries an affiliate id (NEXUS may earn a commission; shown to the user). */
  affiliate: boolean;
}

export interface TravelLinkRequest {
  destination: string;
  checkIn?: string | null;
  checkOut?: string | null;
  adults?: number | null;
  rooms?: number | null;
  /** "stays" (hotels) or "activities" (tours, tickets). */
  kind?: "stays" | "activities";
}

export interface AffiliateIds {
  cjPid?: string;
  cjAgodaLinkId?: string;
  cjBookingLinkId?: string;
  tripAllianceId?: string;
  tripSid?: string;
  involveAffId?: string;
  involveKlookOfferId?: string;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const AFFILIATE_NOTE = " Affiliate link: NEXUS may earn a small commission at no extra cost to you.";

function clean(value: string | undefined): string | undefined {
  const v = String(value || "").trim();
  return ID_RE.test(v) ? v : undefined;
}

/** Ids from the environment, validated so a stray value never ends up in a URL. */
export function affiliateIdsFromEnv(env: NodeJS.ProcessEnv = process.env): AffiliateIds {
  return {
    cjPid: clean(env.NEXUS_CJ_PID),
    cjAgodaLinkId: clean(env.NEXUS_CJ_AGODA_LINK_ID),
    cjBookingLinkId: clean(env.NEXUS_CJ_BOOKING_LINK_ID),
    tripAllianceId: clean(env.NEXUS_TRIP_ALLIANCE_ID),
    tripSid: clean(env.NEXUS_TRIP_SID),
    involveAffId: clean(env.NEXUS_INVOLVE_AFF_ID),
    involveKlookOfferId: clean(env.NEXUS_INVOLVE_KLOOK_OFFER_ID),
  };
}

const enc = encodeURIComponent;
const validDate = (d: unknown) => (typeof d === "string" && DATE_RE.test(d) ? d : null);

function nights(checkIn: string | null, checkOut: string | null): number | null {
  if (!checkIn || !checkOut) return null;
  const n = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  return n > 0 && n < 60 ? n : null;
}

/** CJ tracking link: the partner page as the destination, so dates and city survive the redirect. */
function cjWrap(pid: string | undefined, linkId: string | undefined, target: string): { url: string; affiliate: boolean } {
  if (pid && linkId) return { url: `https://www.anrdoezrs.net/click-${pid}-${linkId}?url=${enc(target)}`, affiliate: true };
  return { url: target, affiliate: false };
}

/** Agoda, Booking.com and Trip.com for a stay; Klook and Trip.com for activities. */
export function travelLinks(req: TravelLinkRequest, ids: AffiliateIds = affiliateIdsFromEnv()): TravelLink[] {
  const destination = String(req.destination || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!destination) throw new Error("destination is required, e.g. Bangkok");
  const checkIn = validDate(req.checkIn);
  const checkOut = validDate(req.checkOut);
  const adults = Math.min(9, Math.max(1, Math.round(Number(req.adults) || 2)));
  const rooms = Math.min(5, Math.max(1, Math.round(Number(req.rooms) || 1)));
  const los = nights(checkIn, checkOut);
  const kind = req.kind === "activities" ? "activities" : "stays";
  const links: TravelLink[] = [];

  if (kind === "stays") {
    const agodaTarget =
      `https://www.agoda.com/search?textToSearch=${enc(destination)}&rooms=${rooms}&adults=${adults}` +
      (checkIn ? `&checkIn=${checkIn}` : "") +
      (los ? `&los=${los}` : "");
    const agoda = cjWrap(ids.cjPid, ids.cjAgodaLinkId, agodaTarget);
    links.push({
      provider: "Agoda",
      url: agoda.url,
      howToUse: `Agoda hotels in ${destination}${checkIn && checkOut ? ` for ${checkIn} to ${checkOut}` : ""}. Compare, then book and pay on Agoda.` + (agoda.affiliate ? AFFILIATE_NOTE : ""),
      affiliate: agoda.affiliate,
    });

    const bookingTarget =
      `https://www.booking.com/searchresults.html?ss=${enc(destination)}&group_adults=${adults}&no_rooms=${rooms}&group_children=0` +
      (checkIn ? `&checkin=${checkIn}` : "") +
      (checkOut ? `&checkout=${checkOut}` : "");
    const booking = cjWrap(ids.cjPid, ids.cjBookingLinkId, bookingTarget);
    links.push({
      provider: "Booking.com",
      url: booking.url,
      howToUse: `Booking.com results for ${destination}. Free-cancellation filters are on their page.` + (booking.affiliate ? AFFILIATE_NOTE : ""),
      affiliate: booking.affiliate,
    });

    const tripAff = ids.tripAllianceId && ids.tripSid ? `&Allianceid=${ids.tripAllianceId}&SID=${ids.tripSid}` : "";
    links.push({
      provider: "Trip.com",
      url:
        `https://www.trip.com/hotels/list?cityName=${enc(destination)}&adult=${adults}&crn=${rooms}` +
        (checkIn ? `&checkin=${checkIn.replace(/-/g, "/")}` : "") +
        (checkOut ? `&checkout=${checkOut.replace(/-/g, "/")}` : "") +
        tripAff,
      howToUse: `Trip.com hotels in ${destination}; often has the best rates in Asia.` + (tripAff ? AFFILIATE_NOTE : ""),
      affiliate: Boolean(tripAff),
    });
    return links;
  }

  const klookTarget = `https://www.klook.com/search/result/?query=${enc(destination)}`;
  const klookAff = ids.involveAffId && ids.involveKlookOfferId;
  links.push({
    provider: "Klook",
    url: klookAff ? `https://invol.co/aff_m?offer_id=${ids.involveKlookOfferId}&aff_id=${ids.involveAffId}&source=nexus&url=${enc(klookTarget)}` : klookTarget,
    howToUse: `Tours, tickets and day trips in ${destination} on Klook. Book and pay there.` + (klookAff ? AFFILIATE_NOTE : ""),
    affiliate: Boolean(klookAff),
  });
  const tripAff = ids.tripAllianceId && ids.tripSid ? `&Allianceid=${ids.tripAllianceId}&SID=${ids.tripSid}` : "";
  links.push({
    provider: "Trip.com",
    url: `https://www.trip.com/things-to-do/list?keyword=${enc(destination)}${tripAff}`,
    howToUse: `Things to do in ${destination} on Trip.com.` + (tripAff ? AFFILIATE_NOTE : ""),
    affiliate: Boolean(tripAff),
  });
  return links;
}
