import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BookListing } from "@/data/types";
import { resolveIsbnCover, resolveTitleCover } from "@/lib/covers";
import { t } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { CONDITION_WORD } from "@/lib/i18n/words";

/**
 * The card a shared link shows: the cover, the title, the author, the price and the condition, drawn
 * in the site's own fonts and colours.
 *
 * This is what makes sharing work at all. WhatsApp and Facebook read the Open Graph tags and draw
 * the picture themselves, so a link with no image is a grey rectangle with a URL in it, and nobody
 * taps that in a group of forty people.
 *
 * The type is the site's: Aref Ruqaa and IBM Plex Sans Arabic on the Arabic card, Fraunces and Plus
 * Jakarta on the English one. The fonts are the same files the pages serve, converted to TTF because
 * the renderer cannot read woff2, and read from public/ so the image and the page cannot drift.
 */

const WIDTH = 1200;
const HEIGHT = 630;

const COLOUR = {
  cream: "#f1e9db",
  cream2: "#f7f1e6",
  brown: "#241a13",
  brown2: "#43301f",
  muted: "#7c6651",
  rule: "#d3c0a7",
  rule2: "#bfa989",
  accent: "#7a2e2e",
  plate: "#e6d8c2",
};

type LoadedFont = { name: string; data: Buffer; weight: 400 | 600; style: "normal" };

/**
 * The fonts, read once per process. The renderer wants an ArrayBuffer per face, and re-reading half
 * a megabyte on every share is work nobody sees the result of.
 */
let fontsPromise: Promise<Record<Locale, LoadedFont[]>> | null = null;

async function readFont(file: string, name: string, weight: 400 | 600): Promise<LoadedFont> {
  const data = await readFile(path.join(process.cwd(), "public", "og", "fonts", file));
  return { name, data, weight, style: "normal" };
}

function loadFonts(): Promise<Record<Locale, LoadedFont[]>> {
  fontsPromise ??= Promise.all([
    readFont("fraunces-600.ttf", "Fraunces", 600),
    readFont("jakarta-600.ttf", "Jakarta", 600),
    readFont("plex-400.ttf", "Plex", 400),
    readFont("plex-600.ttf", "Plex", 600),
  ]).then(([fraunces, jakarta, plex400, plex600]) => ({
    // Both cards register both scripts. A listing's title is whatever the seller typed, so an
    // English card can hold an Arabic title and an Arabic card a Latin one, and the renderer has to
    // have a face with the glyphs either way. The locale only decides which face comes first.
    // Plex comes before the Latin faces on the English card so an Arabic title falls to the one
    // face that shapes it: a Latin font has no Arabic glyphs and the renderer would draw them
    // unjoined, which is what "Arabic title" looked like the first time.
    en: [fraunces, jakarta, plex400, plex600],
    ar: [plex400, plex600, fraunces, jakarta],
  }));
  return fontsPromise;
}

/** A title long enough to break the card is cut, not shrunk: the layout stays the same for every book. */
function clamp(value: string, max: number): string {
  const clean = value.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/**
 * The seller's cover, fetched here rather than handed to the renderer as a URL: a cover that is slow
 * or gone should leave the card with its plate, not leave the whole image failing.
 */
/** What the bytes actually are: the resolver hands back an image without its content type. */
function sniff(bytes: Buffer): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF") return "image/webp";
  return "image/jpeg";
}

/**
 * The cover, from the same chain the page uses: the seller's own image first, then the ISBN, then
 * the title and author. The card was drawing the empty plate for eleven of the twelve listings
 * because it only looked at the field the seller filled, while the pages beside it were showing a
 * real cover resolved from the catalogue.
 */
async function listingCover(book: BookListing): Promise<string | null> {
  if (book.coverUrl) {
    const own = await coverDataUrl(book.coverUrl);
    if (own) return own;
  }
  const resolved = book.isbn
    ? await resolveIsbnCover(book.isbn)
    : await resolveTitleCover(book.title, book.author);
  if (!resolved.cover) return null;
  return `data:${sniff(resolved.cover.bytes)};base64,${resolved.cover.bytes.toString("base64")}`;
}

async function coverDataUrl(url: string | null | undefined): Promise<string | null> {
  if (!url) return null;
  const absolute = url.startsWith("http") ? url : `https://azbakeya.com${url}`;
  try {
    const response = await fetch(absolute, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "image/jpeg";
    if (!type.startsWith("image/")) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}


/**
 * A line of text laid out word by word.
 *
 * The renderer shapes each word correctly but spaces them unevenly: the gap it leaves between two
 * shaped Arabic runs depends on the last letter's form, so "أوراق شمعون المصري" comes out with one
 * tight gap and one wide one. Words as items in a wrapping row with a fixed gap give every space the
 * same width and still break lines the way a paragraph does.
 */
function WordRow({
  text,
  fontSize,
  lineHeight,
  color,
  fontFamily,
  rtl,
}: {
  text: string;
  fontSize: number;
  lineHeight: number;
  color: string;
  fontFamily: string;
  rtl: boolean;
}) {
  const words = text.split(/\s+/).filter(Boolean);
  // Right to left is the word order reversed, not a reversed flex row: the row is laid out the same
  // way in both languages and the line is packed to the edge the language reads from.
  const ordered = rtl ? [...words].reverse() : words;
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        width: "100%",
        justifyContent: rtl ? "flex-end" : "flex-start",
        columnGap: fontSize * 0.26,
        rowGap: fontSize * 0.16,
      }}
    >
      {ordered.map((word, index) => (
        <div
          key={`${word}-${index}`}
          style={{
            display: "flex",
            fontSize,
            lineHeight,
            color,
            fontFamily,
            // Packs the line to the right edge on its own: the renderer's justify-content on a
            // wrapping row does not move a one-word line, and an author's name is often one word.
            marginLeft: rtl && index === 0 ? "auto" : 0,
          }}
        >
          {word}
        </div>
      ))}
    </div>
  );
}

export async function listingCard(book: BookListing, locale: Locale): Promise<ImageResponse> {
  const [fonts, cover] = await Promise.all([loadFonts(), listingCover(book)]);
  const ar = locale === "ar";

  const title = clamp(ar ? book.titleAr || book.title : book.title, 90);
  const author = clamp(ar ? book.authorAr || book.author : book.author, 46);
  const condition = t(locale, CONDITION_WORD[book.condition]);

  const price =
    book.priceEgp === null
      ? ar
        ? "للتبادل"
        : "Exchange only"
      : ar
        ? `${book.priceEgp} جنيهًا`
        : `${book.priceEgp} EGP`;

  const kicker = ar ? "سوق الكتب المستعملة في القاهرة" : "The second-hand book market of Cairo";
  const footer = ar ? "أزبكية · azbakeya.com" : "Azbakeya · azbakeya.com";

  return new ImageResponse(
    (
      <div
        style={{
          width: WIDTH,
          height: HEIGHT,
          display: "flex",
          background: COLOUR.cream,
          position: "relative",
          fontFamily: ar ? "Plex" : "Jakarta",
          // The renderer lays text out in the direction it is told, and Arabic letters are shaped
          // only once the run is read right to left.
          direction: ar ? "rtl" : "ltr",
        }}
      >
        {/* the frame the whole site is set inside */}
        <div
          style={{
            position: "absolute",
            top: 26,
            left: 26,
            right: 26,
            bottom: 26,
            border: `1px solid ${COLOUR.rule2}`,
            display: "flex",
          }}
        />

        <div
          style={{
            display: "flex",
            flexDirection: ar ? "row-reverse" : "row",
            alignItems: "center",
            width: "100%",
            height: "100%",
            padding: "56px 64px",
          }}
        >
          {/* the cover plate */}
          <div
            style={{
              width: 268,
              height: 386,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: COLOUR.plate,
              border: `1px solid ${COLOUR.rule2}`,
              flexShrink: 0,
              overflow: "hidden",
            }}
          >
            {cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={cover} alt="" width={268} height={386} style={{ objectFit: "cover" }} />
            ) : (
              <div
                style={{
                  display: "flex",
                  padding: 24,
                  fontSize: 26,
                  lineHeight: 1.35,
                  color: COLOUR.brown2,
                  fontFamily: ar ? "Plex" : "Fraunces",
                  textAlign: "center",
                }}
              >
                {clamp(book.title, 40)}
              </div>
            )}
          </div>

          {/* the ruled block: what the book is, then what it costs */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              flex: 1,
              height: 386,
              paddingLeft: ar ? 0 : 48,
              paddingRight: ar ? 48 : 0,
            }}
          >
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  width: "100%",
                  justifyContent: ar ? "flex-end" : "flex-start",
                  fontSize: 19,
                  letterSpacing: ar ? 0 : 2.4,
                  textTransform: ar ? "none" : "uppercase",
                  color: COLOUR.muted,
                }}
              >
                {kicker}
              </div>
              <div style={{ display: "flex", width: "100%", marginTop: 18 }}>
                <WordRow
                  text={title}
                  fontSize={title.length > 60 ? 40 : 48}
                  lineHeight={1.18}
                  color={COLOUR.brown}
                  fontFamily={ar ? "Plex" : "Fraunces"}
                  rtl={ar}
                />
              </div>
              <div style={{ display: "flex", width: "100%", marginTop: 14 }}>
                <WordRow
                  text={author}
                  fontSize={25}
                  lineHeight={1.3}
                  color={COLOUR.brown2}
                  fontFamily={ar ? "Plex" : "Jakarta"}
                  rtl={ar}
                />
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  width: "100%",
                  flexDirection: ar ? "row-reverse" : "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderTop: `1px solid ${COLOUR.rule}`,
                  paddingTop: 18,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    fontSize: ar ? 40 : 44,
                    color: COLOUR.accent,
                    fontFamily: ar ? "Plex" : "Fraunces",
                  }}
                >
                  {price}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    border: `1px solid ${COLOUR.rule2}`,
                    padding: "7px 16px",
                    fontSize: 20,
                    color: COLOUR.brown2,
                  }}
                >
                  {condition}
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  width: "100%",
                  marginTop: 16,
                  fontSize: 18,
                  color: COLOUR.muted,
                  letterSpacing: ar ? 0 : 1.6,
                  justifyContent: ar ? "flex-end" : "flex-start",
                }}
              >
                {footer}
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT, fonts: fonts[locale] },
  );
}

export const OG_SIZE = { width: WIDTH, height: HEIGHT };
