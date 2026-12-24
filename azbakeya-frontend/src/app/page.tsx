import type { Metadata } from "next";
import Link from "next/link";
import { CategoryTiles } from "@/components/CategoryTiles";
import { GetToTheMarket } from "@/components/GetToTheMarket";
import { SearchBar } from "@/components/SearchBar";
import { Shelf } from "@/components/Shelf";
import { Wordmark } from "@/components/Wordmark";
import { ArrowRightIcon } from "@/components/icons";
import { hrefFor } from "@/lib/i18n/locales";
import { liveGenreCounts, liveGenres, liveListings } from "@/lib/live";
import { languageAlternates } from "@/lib/seo";

// This page is the English home. Every address it writes goes through hrefFor, so a path
// cannot be written here without its language: hand-written ones sent English readers into the
// Arabic pages.
const en = (path: string) => hrefFor("en", path);

const BAND_ITEMS = [
  { no: "01", title: "Free to list", body: "No listing fee" },
  { no: "02", title: "No commission", body: "You keep the price" },
  { no: "03", title: "Your price", body: "Buyers contact you" },
];

export const metadata: Metadata = {
  title: { absolute: "Azbakeya — Second-hand books in Egypt" },
  description:
    "Second-hand books in Egypt, listed by their owners and by bookshops in Cairo and beyond. The seller sets the price and the buyer contacts them directly.",
  alternates: { canonical: "/en", languages: languageAlternates("/") },
};

export default async function HomePage() {
  // The home page shows the same catalogue as /browse, not a sample list: what he sees here is
  // what is actually listed.
  const [live, exchange, genres, genreCounts] = await Promise.all([
    liveListings("pageSize=12&sort=newest"),
    liveListings("pageSize=8&listingType=EXCHANGE"),
    liveGenres(),
    liveGenreCounts(),
  ]);
  const recent = live.listings;
  const popular = exchange.listings;
  const last = String(recent.length).padStart(3, "0");

  return (
    <>
      <div className="shell">
        <section className="section phone-hero grid-12 border-b border-rule-2">
          <div className="lg:col-span-7 lg:border-r lg:border-rule lg:pr-12">
            <p className="t-label text-muted">The second-hand book market of Cairo, online</p>
            <h1 className="t-display mt-4 text-brown">
              Give Books a
              <br />
              <em className="font-normal italic">Second Life.</em>
            </h1>
            <div className="mt-5 h-px w-full bg-rule-2" />
            <p className="t-prose mt-5 max-w-[430px] text-brown-2">
              Discover pre-loved books, find hidden gems, and give your old favorites a new home.
            </p>
            <div className="mt-5 max-w-[540px]">
              <SearchBar label="Search the archive" />
            </div>

            {/* the phone: one visible button under the search, and the catalogue's own numbers */}
            <Link
              href={en("/sell")}
              className="mt-2.5 flex h-[52px] items-center justify-between gap-3 border border-rule-2 bg-cream-2 px-3.5 sm:hidden"
            >
              <span className="text-[11px] tracking-[0.16em] uppercase text-brown">
                + Sell a book
              </span>
              <span className="truncate text-[10px] tracking-[0.1em] uppercase text-muted">
                Free to list · no commission
              </span>
            </Link>
            <p className="t-label mt-4 text-[10px] tracking-[0.18em] text-muted sm:hidden">
              {live.total} books listed · {genres.length} categories · Cairo
            </p>

            <div className="t-label mt-5 hidden flex-wrap gap-6 sm:flex">
              <Link href={en("/browse")} className="border-b border-brown pb-1 text-brown">
                Browse the archive
              </Link>
              <Link
                href={en("/sell")}
                className="border-b border-rule-2 pb-1 text-brown-2 transition-colors duration-[140ms] hover:border-brown hover:text-brown"
              >
                Sell a book
              </Link>
            </div>
          </div>

          <div className="hidden flex-col justify-center pt-8 sm:flex lg:col-span-5 lg:pt-0 lg:pl-12">
            <div className="border border-brown bg-cream-2 p-2">
              <div className="border border-rule-2 px-4 pt-5 pb-3.5 text-center">
                <Wordmark size="plate" className="mx-auto" />
                <p className="t-label mt-3 text-muted">Azbakeya</p>
                <p dir="rtl" lang="ar" className="mt-3 font-arabic-ui text-[13px] text-brown-2">
                  سوق الكتب المستعملة — القاهرة
                </p>
                <div className="t-label mt-3.5 flex justify-between border-t border-rule pt-2.5 text-[8.5px] text-muted">
                  <span>Cairo</span>
                  <span>Free to list</span>
                  <span>No commission</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="shell">
        <CategoryTiles locale="en" genres={genres} counts={genreCounts} total={live.total} />
      </div>

      <div className="shell">
        <section className="section phone-section">
          <div className="section-head">
            <h2 className="t-h2 text-brown">Recently listed</h2>
            <p className="t-label text-muted">
              Index 01—{last} of {live.total} · newest first
            </p>
          </div>

          {recent.length === 0 ? (
            <div className="border-t border-brown py-8">
              <p className="t-h3 text-brown">Nothing is listed yet.</p>
              <p className="t-prose mt-2 text-brown-2">
                The catalogue is empty. List a book and it appears here and on Browse at once.
              </p>
              <Link
                href={en("/sell")}
                className="t-label mt-4 inline-flex h-11 items-center gap-2.5 border border-brown px-5 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
              >
                Sell a book
                <ArrowRightIcon size={14} />
              </Link>
            </div>
          ) : (
            <Shelf
              books={recent}
              label="Recently listed books"
              note="Drag the shelf, or use the arrow keys"
            />
          )}

          {/* the phone: the plate becomes a band under the shelf, so the identity still lands on
              the first screen without spending a whole screen on it */}
          <div className="mt-7 flex items-center justify-between gap-3 border border-rule-2 bg-cream-2 px-3.5 py-3 sm:hidden">
            <Wordmark size="band" />
            <p className="text-right text-[9px] leading-[1.7] tracking-[0.16em] uppercase text-muted">
              Cairo
              <br />
              Free to list · no commission
            </p>
          </div>
        </section>

        {popular.length > 0 && (
          <section className="section phone-section">
            <div className="section-head">
              <h2 className="t-h2 text-brown">Available to exchange</h2>
              <p className="t-label text-muted">Swaps, no price · {popular.length} entries</p>
            </div>
            <Shelf
              books={popular}
              label="Books available to exchange"
              note="Swaps, no price. Drag or use the arrow keys"
            />
          </section>
        )}

        <section className="section phone-section">
          <div className="section-head">
            <h2 className="t-h2 text-brown">Bookstores on Azbakeya</h2>
            <Link
              href={en("/register?type=bookstore")}
              className="t-label inline-flex h-11 items-center border border-brown px-4 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
            >
              List your bookstore
            </Link>
          </div>
          <div className="border-t border-brown pt-6">
            <p className="t-prose max-w-[560px] text-brown-2">
              Bookshops list their stock the same way readers do: free, no commission, every price
              set by the shop. A bookshop profile shows its branches and its catalogue.
            </p>
            <Link
              href={en("/register?type=bookstore")}
              className="t-label mt-4 inline-flex h-11 items-center gap-2.5 border border-brown px-5 text-brown transition-colors duration-[140ms] hover:bg-brown hover:text-cream-2"
            >
              Open a bookshop account
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        </section>

        {/* The place the site is named after: how to get to the market itself. */}
        <GetToTheMarket locale="en" />
      </div>

      <section className="bg-brown text-cream">
        <div className="shell grid gap-8 py-12 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-12">
          <div>
            <h2 className="t-h2 text-cream">Have books you no longer read?</h2>
            <p className="t-prose mt-3 max-w-[400px] text-[#d9c9b4]">
              Give them a new home. Listing your books on Azbakeya is free, and the price is always
              yours to set.
            </p>
            <Link
              href={en("/sell")}
              className="t-label mt-4 inline-flex h-11 items-center gap-2.5 bg-cream px-5 text-brown transition-colors duration-[140ms] ease-out hover:bg-cream-2"
            >
              List a Book for Free
              <ArrowRightIcon size={14} />
            </Link>
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {BAND_ITEMS.map((item) => (
              <div key={item.no} className="border-l border-[#4a3524] pl-3.5">
                <i className="t-label block not-italic text-[#bfae99]">{item.no}</i>
                <b className="t-h3 mt-1.5 block text-cream">{item.title}</b>
                <span className="t-label block text-[#bfae99]">{item.body}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
