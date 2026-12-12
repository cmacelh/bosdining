// Server-only helper for Google Places API (New) Text Search.
import type { BookingPlatform } from "@/lib/bookingResolver";
import { cuisineLabel, cuisinesMentioned, isCoreArea, neighborhoodFromAddress } from "@/lib/geo";

export interface PlaceResult {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  addressComponents?: { longText?: string; types?: string[] }[];
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  googleMapsUri?: string;
  priceLevel?: string;
  primaryType?: string;
  types?: string[];
  primaryTypeDisplayName?: { text?: string };
  /** Category shown on Google Maps. Often more specific than primaryType ("Lebanese restaurant"). */
  googleMapsTypeLabel?: { text?: string };
  editorialSummary?: { text?: string };
  generativeSummary?: { overview?: { text?: string } };
  businessStatus?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  currentOpeningHours?: { openNow?: boolean };
  photos?: { name?: string }[];
}

export type Discovery = "news" | "fallback" | "scout";

export interface NewsSource {
  publisher: string;
  title: string;
  url: string;
  publishedAt: string;
}

/** Shape the UI expects for a discovered restaurant. */
export interface ScoutedRestaurant {
  id: string;
  name: string;
  neighborhood: string;
  cuisine: string;
  isVip: boolean;
  isNewOpening: boolean;
  discovery: Discovery;
  debutBadge: string;
  vibes: string[];
  /** Discovered spots have no known booking platform or drop rule. */
  platform?: BookingPlatform;
  dropRule?: string;
  insiderTip: string;
  mustOrder: string[];
  websiteUri?: string;
  mapsUri?: string;
  reviewCount?: number;
  address?: string;
  hours?: string[];
  openNow?: boolean;
  photoName?: string;
  source?: NewsSource;
}

const BOSTON_BIAS = {
  circle: { center: { latitude: 42.3555, longitude: -71.0656 }, radius: 25000 },
};

const BASE_FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.shortFormattedAddress",
  "places.addressComponents",
  "places.rating",
  "places.userRatingCount",
  "places.websiteUri",
  "places.googleMapsUri",
  "places.priceLevel",
  "places.primaryType",
  "places.types",
  "places.primaryTypeDisplayName",
  "places.googleMapsTypeLabel",
  "places.editorialSummary",
  "places.generativeSummary",
  "places.businessStatus",
];

// Hours + photos (used for news enrichment and scouting cards)
const RICH_FIELDS = [...BASE_FIELDS, "places.regularOpeningHours", "places.currentOpeningHours.openNow", "places.photos"];

export class PlacesError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}

export async function searchPlaces(
  textQuery: string,
  maxResultCount = 10,
  opts: { rich?: boolean; restaurantsOnly?: boolean } = {}
): Promise<PlaceResult[]> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new PlacesError("GOOGLE_MAPS_API_KEY is not configured", 500);

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": (opts.rich === false ? BASE_FIELDS : RICH_FIELDS).join(","),
    },
    body: JSON.stringify({
      textQuery: textQuery.slice(0, 300),
      ...(opts.restaurantsOnly === false ? {} : { includedType: "restaurant" }),
      locationBias: BOSTON_BIAS,
      maxResultCount,
      languageCode: "en",
    }),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok) throw new PlacesError(data?.error?.message || `Google Places error (${res.status})`, res.status);
  return (data.places as PlaceResult[] | undefined) ?? [];
}

/** Kept for compatibility: now means "Boston, Cambridge, Somerville or Brookline". */
export const isGreaterBoston = isCoreArea;

/**
 * Mood tags inferred from descriptive text (article excerpt, place type,
 * Google's editorial summary, price level). Used to match the mood picker.
 */
export function inferVibes(text: string, p: PlaceResult): string[] {
  const hay = `${text} ${p.primaryTypeDisplayName?.text ?? ""} ${p.primaryType ?? ""} ${
    p.editorialSummary?.text ?? ""
  }`.toLowerCase();
  const pricey = p.priceLevel === "PRICE_LEVEL_EXPENSIVE" || p.priceLevel === "PRICE_LEVEL_VERY_EXPENSIVE";
  const vibes = new Set<string>();
  if (/cozy|intimate|candle|enoteca|wine bar|tiny|hideaway|neighborhood (spot|gem)|snug/.test(hay)) vibes.add("Cozy & Intimate");
  if (/date night|romantic|candle|intimate|wine bar|omakase|tasting menu/.test(hay)) vibes.add("Date Night");
  if (/cocktail|martini|lounge|speakeasy|wine bar|natural wine|spritz|negroni|bar_|aperitivo/.test(hay))
    vibes.add("Girls' Night & Cocktails");
  if (/glam|supper club|dress|chandelier|opulent|swanky|elegant|luxur|grand|velvet/.test(hay)) vibes.add("Glamorous & Dress Up");
  if (pricey || /steak|omakase|tasting menu|caviar|wagyu|fine dining|power lunch/.test(hay)) vibes.add("Power Dinner & Luxe");
  if (/patio|rooftop|terrace|outdoor|garden|waterfront|harbor view/.test(hay)) vibes.add("Patio & People Watching");
  if (/izakaya|scene|late-night|late night|buzzy|lively|dj|party|high-energy|food hall|sports bar/.test(hay))
    vibes.add("High-Energy & Scene");
  if (vibes.size === 0) vibes.add(pricey ? "Date Night" : "High-Energy & Scene");
  return Array.from(vibes).slice(0, 4);
}

export function toRestaurant(
  p: PlaceResult,
  opts: { discovery: Discovery; vibeText: string; debutBadge?: string; source?: NewsSource; tip?: string }
): ScoutedRestaurant {
  const name = p.displayName?.text || "Unnamed spot";
  const reviews = p.userRatingCount ?? 0;
  const rating = p.rating ? `${p.rating.toFixed(1)} ★ (${reviews.toLocaleString()} reviews)` : "Not yet rated";
  return {
    id: `${opts.discovery}-${p.id ?? name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name,
    neighborhood: neighborhoodFromAddress(p),
    // Cuisine comes from Google's type or the article text; never from the user's search words
    cuisine: [cuisineLabel(p, opts.discovery === "news" ? opts.vibeText : ""), rating].filter(Boolean).join(" • "),
    isVip: false,
    isNewOpening: opts.discovery !== "scout",
    discovery: opts.discovery,
    debutBadge: opts.debutBadge ?? (opts.discovery === "scout" ? "SCOUTED" : "NEW OPENING"),
    vibes: inferVibes(opts.vibeText, p),
    // Only real copy: article excerpt or Google's editorial summary. Never the street address.
    insiderTip: opts.tip || p.editorialSummary?.text || "",
    mustOrder: [],
    websiteUri: p.websiteUri,
    mapsUri: p.googleMapsUri,
    reviewCount: reviews,
    address: p.shortFormattedAddress || p.formattedAddress,
    hours: p.regularOpeningHours?.weekdayDescriptions,
    openNow: p.currentOpeningHours?.openNow,
    photoName: p.photos?.[0]?.name,
    source: opts.source,
  };
}

/** Query asks for new/recent places ("new Italian opening in the South End"). */
export const NEW_INTENT_RE = /\b(new|newest|newly|opening|openings|opened|just opened|debut|recently)\b/i;
/** Above this many Google reviews a place is treated as established for "new" queries. */
export const ESTABLISHED_REVIEW_COUNT = 500;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Drop neighborhood names so a Places text search keeps the cuisine and "new" terms. */
function queryWithoutAreas(query: string, areas: string[]): string {
  let q = query;
  for (const a of [...areas].sort((x, y) => y.length - x.length)) {
    const name = escapeRegExp(a);
    q = q.replace(new RegExp(`\\b(?:in|on|at|near)\\s+(?:the\\s+)?${name}\\b`, "gi"), " ");
    q = q.replace(new RegExp(`\\b${name}\\b`, "gi"), " ");
  }
  return q.replace(/\s+/g, " ").replace(/\s+([,])/g, "$1").trim();
}

function placeMatchesCuisines(p: PlaceResult, wanted: string[]): boolean {
  const hay = [
    cuisineLabel(p),
    p.primaryTypeDisplayName?.text ?? "",
    p.primaryType ?? "",
    ...(p.types ?? []),
    p.googleMapsTypeLabel?.text ?? "",
    p.editorialSummary?.text ?? "",
    p.generativeSummary?.overview?.text ?? "",
  ].join(" ");
  return wanted.some((c) => new RegExp(`\\b${escapeRegExp(c)}\\b`, "i").test(hay));
}

/**
 * On-demand mood/craving scout (Places only).
 * - areas: keep only these neighborhoods/cities (e.g. ["South End"])
 * - preferNew: drop established places (≥500 reviews) and rank fewest reviews first
 * When the query also names a cuisine, neighborhood does not drop that cuisine:
 * Places is searched without the neighborhood phrase, non-matching cuisines are
 * removed, and places in the named neighborhood are ranked first.
 */
export async function scoutOpenings(
  query: string,
  limit = 8,
  opts: { areas?: string[]; preferNew?: boolean } = {}
): Promise<ScoutedRestaurant[]> {
  const preferNew = opts.preferNew ?? NEW_INTENT_RE.test(query);
  const areas = opts.areas ?? [];
  const cuisines = preferNew ? cuisinesMentioned(query) : [];
  const cuisineAndArea = cuisines.length > 0 && areas.length > 0;
  const textQuery = cuisineAndArea ? queryWithoutAreas(query, areas) || query : query;
  const places = await searchPlaces(textQuery, 20);
  let kept = places.filter((p) => p.businessStatus === "OPERATIONAL" && isCoreArea(p));
  if (cuisineAndArea) kept = kept.filter((p) => placeMatchesCuisines(p, cuisines));
  const inArea = (p: PlaceResult) =>
    areas.some((a) => a.toLowerCase() === neighborhoodFromAddress(p).toLowerCase());
  if (areas.length && !cuisineAndArea) kept = kept.filter(inArea);
  if (preferNew) kept = kept.filter((p) => (p.userRatingCount ?? 0) < ESTABLISHED_REVIEW_COUNT);
  kept.sort((a, b) => {
    const areaDelta = cuisineAndArea ? Number(inArea(b)) - Number(inArea(a)) : 0;
    if (areaDelta) return areaDelta;
    return preferNew ? (a.userRatingCount ?? 0) - (b.userRatingCount ?? 0) : 0;
  });
  return kept.slice(0, limit).map((p) => toRestaurant(p, { discovery: "scout", vibeText: query }));
}

export const FALLBACK_REVIEW_THRESHOLD = 150;

/**
 * FALLBACK ONLY: Places results with < 150 reviews, used when news sources
 * don't yield enough verified openings.
 */
export async function lowReviewFallback(limit: number): Promise<ScoutedRestaurant[]> {
  const places = await searchPlaces(
    "new restaurant recently opened Boston Cambridge Somerville Brookline",
    20
  );
  return places
    .filter(
      (p) =>
        p.businessStatus === "OPERATIONAL" &&
        isGreaterBoston(p) &&
        (p.userRatingCount ?? 0) < FALLBACK_REVIEW_THRESHOLD
    )
    .slice(0, limit)
    .map((p) =>
      toRestaurant(p, {
        discovery: "fallback",
        vibeText: "",
        debutBadge: "LIKELY NEW",
        tip: `Few Google reviews yet (${p.userRatingCount ?? 0}), so likely recently opened. Not confirmed by news coverage.`,
      })
    );
}

export const DEFAULT_OPENINGS_QUERY =
  "New restaurant or cocktail bar recently opened in Boston Back Bay, South End, Seaport, or Cambridge";
