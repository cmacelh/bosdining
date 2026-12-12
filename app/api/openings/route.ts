import { NextResponse } from "next/server";
import { getNewOpenings } from "@/lib/newsOpenings";
import {
  DEFAULT_OPENINGS_QUERY,
  NEW_INTENT_RE,
  PlacesError,
  scoutOpenings,
  type ScoutedRestaurant,
} from "@/lib/places";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const KNOWN_AREAS = [
  "South End", "Back Bay", "Beacon Hill", "North End", "Seaport", "Downtown", "Chinatown", "Fenway",
  "South Boston", "East Boston", "Charlestown", "Jamaica Plain", "Allston", "Brighton", "Roxbury",
  "West End", "Dorchester", "Cambridge", "Somerville", "Brookline",
];
const FILLER = new Set(
  "a an the and or in on at of for to near like new newest newly opening openings opened just recently debut spot spots place places restaurant restaurants bar bars boston best good find me some".split(" ")
);

/** Areas named in a free-text query ("... in the South End" → ["South End"]). */
function areasInQuery(q: string): string[] {
  return KNOWN_AREAS.filter((a) => new RegExp(`\\b${a}\\b`, "i").test(q));
}

/** News-verified openings matching the query's area + descriptive words (used for "new ..." queries). */
function matchNewsOpenings(news: ScoutedRestaurant[], query: string, areas: string[]): ScoutedRestaurant[] {
  let q = query.toLowerCase();
  for (const a of areas) q = q.replace(a.toLowerCase(), " ");
  const words = q.split(/[^a-z]+/).filter((w) => w.length > 2 && !FILLER.has(w));
  return news.filter((r) => {
    if (areas.length && !areas.some((a) => a.toLowerCase() === r.neighborhood.toLowerCase())) return false;
    if (!words.length) return true;
    const hay = `${r.name} ${r.cuisine} ${r.insiderTip} ${r.vibes.join(" ")}`.toLowerCase();
    return words.some((w) => hay.includes(w.replace(/s$/, "")));
  });
}

async function respond(query: string, areaOverride?: string[]) {
  try {
    const areas = areaOverride?.length ? areaOverride : areasInQuery(query);
    const preferNew = NEW_INTENT_RE.test(query);

    const scouted = await scoutOpenings(query, 8, { areas, preferNew });

    let fromNews: ScoutedRestaurant[] = [];
    if (preferNew) {
      try {
        const { openings } = await getNewOpenings();
        fromNews = matchNewsOpenings(openings.filter((o) => o.discovery === "news"), query, areas);
      } catch {
        /* news feed unavailable: Places results only */
      }
    }

    const seen = new Set<string>();
    const openings = [...fromNews, ...scouted].filter((r) => {
      const k = r.name.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    return NextResponse.json({ success: true, query, areas, preferNew, openings });
  } catch (e) {
    const status = e instanceof PlacesError ? e.status : 500;
    const error = e instanceof Error ? e.message : "Unknown error";
    return NextResponse.json({ success: false, error, openings: [] }, { status });
  }
}

/** Default scout feed. */
export async function GET() {
  return respond(DEFAULT_OPENINGS_QUERY);
}

/** On-demand scout: body { query: string, areas?: string[] } */
export async function POST(request: Request) {
  let query = "";
  let areas: string[] | undefined;
  try {
    const body = await request.json();
    query = typeof body?.query === "string" ? body.query.trim().slice(0, 300) : "";
    if (Array.isArray(body?.areas)) {
      areas = body.areas.filter((a: unknown): a is string => typeof a === "string" && KNOWN_AREAS.includes(a));
    }
  } catch {
    /* fall through */
  }
  return respond(query || DEFAULT_OPENINGS_QUERY, areas);
}
