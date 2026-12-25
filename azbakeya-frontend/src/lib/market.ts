/**
 * The real market this site is named after: سور الأزبكية, the book wall along Azbakeya Garden in
 * central Cairo, between Attaba Square and the National Theatre.
 *
 * These are facts about a place, not a listing, so they live here rather than in the database:
 * one file to correct when the market is moved or rebuilt again, which it has been before. The
 * address is the one the Egyptian press and Cairo guide listings give for the wall as it stands
 * today (Azbakeya Garden, opposite the National Theatre, Attaba), and the transport line names
 * the stop the same sources name: Attaba, on metro lines 2 and 3, a few minutes' walk from the
 * garden.
 *
 * Eyad is the authority on both lines: he said he would send the transport wording himself, so
 * this is the one place to swap it in.
 */

export const market = {
  name: { ar: "سور الأزبكية", en: "Sour El Azbakeya" },
  address: {
    ar: "حديقة الأزبكية، أمام المسرح القومي، ميدان العتبة، وسط القاهرة",
    en: "Azbakeya Garden, opposite the National Theatre, Attaba Square, central Cairo",
  },
  transport: {
    ar: "مترو العتبة، الخط الثاني والثالث، وعلى بعد دقايق مشي من الحديقة",
    en: "Attaba metro, lines 2 and 3, a few minutes' walk from the garden",
  },
} as const;

/**
 * A link to the place, not a map dropped into the page: the page stays one page, and the map opens
 * where maps belong. The query is the place's name, so the result follows the market if the city
 * moves it again instead of pointing at a pin that has gone stale.
 */
export function mapHref(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

// The market's own pin, not a search: Eyad sent this place (Al-Azbakiyya Wall Book Market, Ghayt
// Al Adah, Attaba) and the short link is kept verbatim, so the button lands on the wall itself
// rather than on a list of results a text query could put somewhere else.
export const marketMapHref = "https://maps.app.goo.gl/tSJ6uQ41TT1YDe3D9";
