export type BookingPlatform = "Resy" | "OpenTable" | "SevenRooms" | "Tock" | "MajorDomo";

/**
 * Plain search link for booking. We no longer guess venue slugs (e.g.
 * resy.com/cities/bos/venues/lulu-green), which can 404.
 * - OpenTable: its own search, pre-filled with name + date.
 * - Everything else: a web search for "<name> <platform> Boston reservations".
 */
export function getBookingUrl(platform: BookingPlatform | undefined, restaurantName: string, date: string): string {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
  if (platform === "OpenTable") {
    const dt = safeDate ? `&dateTime=${safeDate}T19%3A00` : "";
    return `https://www.opentable.com/s?term=${encodeURIComponent(restaurantName)}${dt}&metroId=7`;
  }
  const q = [restaurantName, platform, "Boston reservations"].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/** Alias used by the UI layer. */
export type Platform = BookingPlatform;
