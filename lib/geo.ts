// Location + cuisine helpers derived from Google Places address data.
import type { PlaceResult } from "@/lib/places";

/** Boston ZIP → neighborhood (derived from the street address, not Places' "neighborhood" guess). */
const BOSTON_ZIP_HOOD: Record<string, string> = {
  "02108": "Beacon Hill",
  "02109": "Downtown",
  "02110": "Downtown",
  "02111": "Chinatown",
  "02113": "North End",
  "02114": "Beacon Hill",
  "02115": "Fenway",
  "02116": "Back Bay",
  "02118": "South End",
  "02119": "Roxbury",
  "02120": "Mission Hill",
  "02121": "Dorchester",
  "02122": "Dorchester",
  "02124": "Dorchester",
  "02125": "Dorchester",
  "02126": "Mattapan",
  "02127": "South Boston",
  "02128": "East Boston",
  "02129": "Charlestown",
  "02130": "Jamaica Plain",
  "02131": "Roslindale",
  "02132": "West Roxbury",
  "02134": "Allston",
  "02135": "Brighton",
  "02136": "Hyde Park",
  "02163": "Allston",
  "02199": "Back Bay",
  "02203": "Downtown",
  "02210": "Seaport",
  "02215": "Fenway",
  "02222": "West End",
};

const CITY_ZIPS: Record<string, string[]> = {
  Cambridge: ["02138", "02139", "02140", "02141", "02142"],
  Somerville: ["02143", "02144", "02145"],
  Brookline: ["02445", "02446", "02447"],
};

export const CORE_CITIES = ["Boston", "Cambridge", "Somerville", "Brookline"] as const;

function component(p: PlaceResult, type: string): string | undefined {
  return p.addressComponents?.find((c) => c.types?.includes(type))?.longText;
}

function zipOf(p: PlaceResult): string {
  return component(p, "postal_code") ?? p.formattedAddress?.match(/\b(0\d{4})\b/)?.[1] ?? "";
}

/** Which core city a place is in (by ZIP first, then locality), or null if outside the four. */
export function coreCityOf(p: PlaceResult): (typeof CORE_CITIES)[number] | null {
  const zip = zipOf(p);
  if (BOSTON_ZIP_HOOD[zip]) return "Boston";
  for (const [city, zips] of Object.entries(CITY_ZIPS)) if (zips.includes(zip)) return city as "Cambridge";
  const locality = component(p, "locality") ?? "";
  return (CORE_CITIES as readonly string[]).includes(locality) ? (locality as "Boston") : null;
}

export const isCoreArea = (p: PlaceResult) => coreCityOf(p) !== null;

/** Neighborhood for display + filtering, derived from the address ZIP. */
export function neighborhoodFromAddress(p: PlaceResult): string {
  const zip = zipOf(p);
  if (BOSTON_ZIP_HOOD[zip]) return BOSTON_ZIP_HOOD[zip];
  return coreCityOf(p) ?? component(p, "locality") ?? "Greater Boston";
}

/* ---------------- cuisine ---------------- */

const GENERIC_TYPES = new Set([
  "restaurant", "food", "point_of_interest", "establishment", "store", "meal_takeaway", "meal_delivery",
  "bar_and_grill", "event_venue", "night_club", "tourist_attraction",
]);

// Article/summary keywords → label (first match wins; ordered specific → general)
const CUISINE_WORDS: [RegExp, string][] = [
  [/\blebanese\b/i, "Lebanese"],
  [/\bperuvian\b|\bnikkei\b/i, "Peruvian"],
  [/\bomakase\b|\bsushi\b/i, "Sushi & Japanese"],
  [/\bizakaya\b|\bjapanese\b|\bramen\b/i, "Japanese"],
  [/\bkorean\b/i, "Korean"],
  [/\bxiao long bao\b|\bsoup dumpling|\bshanghai|\bsichuan|\bcantonese|\bchinese\b|\bnoodle/i, "Chinese"],
  [/\bthai\b/i, "Thai"],
  [/\bvietnamese\b|\bpho\b/i, "Vietnamese"],
  [/\bindian\b|\bbiryani\b/i, "Indian"],
  [/\bmexican\b|\btaqueria\b|\btacos?\b/i, "Mexican"],
  [/\bbasque\b|\bspanish\b|\btapas\b|\bpintxos?\b/i, "Spanish"],
  [/\bgreek\b|\bestiatorio\b/i, "Greek"],
  [/\bturkish\b|\bmeze\b|\bmezze\b|\bmiddle eastern\b/i, "Middle Eastern"],
  [/\bmediterranean\b/i, "Mediterranean"],
  [/\bfrench\b|\bbistro\b|\bbrasserie\b/i, "French"],
  [/\bpizza|\bpizzeria\b/i, "Pizza"],
  [/\bpasta\b|\btrattoria\b|\benoteca\b|\bitalian\b|\bsouthern italian|\bcicchetti\b/i, "Italian"],
  [/\bsteak/i, "Steakhouse"],
  [/\boyster|\bseafood\b|\bfish\b/i, "Seafood"],
  [/\bvegan\b|\bvegetarian\b|\bplant-based\b|\bvegetables are the star\b/i, "Vegetable-forward"],
  [/\bwine bar\b|\bnatural wine\b/i, "Wine bar"],
  [/\bcocktail\b|\bspeakeasy\b|\blounge\b/i, "Cocktail bar"],
  [/\bbakery\b|\bpastr(y|ies)\b|\bbagel/i, "Bakery"],
  [/\bcoffee\b|\bcaf[eé]\b|\bmatcha\b|\btea\b/i, "Café"],
  [/\bpub\b|\btavern\b/i, "Pub"],
  [/\bamerican\b|\bburger/i, "American"],
];

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Real cuisine label: specific Google type ("italian_restaurant", "wine_bar"),
 * else keywords from the article / Google summary, else Google's display type.
 */
export function cuisineLabel(p: PlaceResult, contextText = ""): string {
  const specific = (p.types ?? []).find((t) => !GENERIC_TYPES.has(t) && /_(restaurant|bar|shop|house)$|^(bakery|cafe|bar|pub|wine_bar|steak_house)$/.test(t));
  const display = p.primaryTypeDisplayName?.text ?? "";
  if (display && !/^restaurant$/i.test(display)) return display;
  if (specific) return titleCase(specific.replace(/_/g, " "));
  const hay = `${contextText} ${p.editorialSummary?.text ?? ""} ${p.displayName?.text ?? ""}`;
  for (const [re, label] of CUISINE_WORDS) if (re.test(hay)) return label;
  return display || "Restaurant";
}
