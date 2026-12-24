import type { Metadata } from "next";
import Link from "next/link";
import { languageAlternates } from "@/lib/seo";
import { cx, pageTitle, sectionTitle } from "@/lib/ui";

export const metadata: Metadata = {
  title: "How to use Azbakeya",
  description:
    "Everything the site does today: finding a book, reaching the person offering it, listing your own, exchanges, messages, notifications and your account.",
  alternates: {
    canonical: "/en/guide",
    languages: languageAlternates("/guide"),
  },
};

/**
 * The features guide, in English. Same sections and same facts as the Arabic page: both describe
 * only what the site already does. Text only, on purpose — the screenshots come later.
 */
const SECTIONS: { id: string; title: string; lead: string; items: { title: string; body: string }[] }[] = [
  {
    id: "browse",
    title: "Finding a book",
    lead: "Start from search or from the catalogue, reach one copy, then talk to the person offering it.",
    items: [
      {
        title: "Search",
        body: "Search by title, author or ISBN from the top of any page.",
      },
      {
        title: "Browse and filters",
        body: "Narrow the catalogue by genre, governorate and district, price range, condition, language, listing type (sale or exchange) and who is offering it (an individual or a bookstore).",
      },
      {
        title: "Order and view",
        body: "Sort by newest, or by price either way, and switch between a grid and a list.",
      },
      {
        title: "The filters you chose",
        body: "Each one becomes a chip above the list. Press a chip to clear that filter, or Clear all to clear them together.",
      },
      {
        title: "Genres",
        body: "From the home page, one press opens any genre with the number of books in it.",
      },
    ],
  },
  {
    id: "book",
    title: "The book's page",
    lead: "Every listing has a page of its own: the photos, the copy's details, the price and the person offering it.",
    items: [
      {
        title: "Photos",
        body: "Press any photo to enlarge it. The first one is the cover.",
      },
      {
        title: "The copy's details",
        body: "Condition, edition, publisher, language, page count, genre, number of copies and where the copy is.",
      },
      {
        title: "Price",
        body: "It is the lister's own price, as they typed it. We add nothing to it and change nothing.",
      },
      {
        title: "Save the book",
        body: "Saving puts the copy in Favorites, with its price and place.",
      },
      {
        title: "Share",
        body: "Send it on WhatsApp, or copy the message and paste it into Facebook or anywhere else.",
      },
      {
        title: "Report a listing",
        body: "For a wrong price, a counterfeit copy or a duplicate. Moderators read every report, and the lister is never told who sent it.",
      },
      {
        title: "If the copy has sold",
        body: "Where the buttons were, a link searches for a similar copy.",
      },
    ],
  },
  {
    id: "contact",
    title: "Reaching the person offering the book",
    lead: "No basket and no payment on Azbakeya: you and the lister agree the price and the handover, and the site puts you in touch.",
    items: [
      {
        title: "A message on Azbakeya",
        body: "It opens a conversation between you about this book, and it stays in Messages.",
      },
      {
        title: "WhatsApp",
        body: "If they added a number, a message opens with the book and its price ready.",
      },
      {
        title: "Facebook",
        body: "If they added a page, it opens.",
      },
      {
        title: "After you sign in",
        body: "Contact details appear once you are signed in, and you come back to the same listing afterwards.",
      },
      {
        title: "Your own listing",
        body: "There is no contact button on your own book; buyers reach you in Messages.",
      },
      {
        title: "Their profile",
        body: "From the listing you can open their profile and see everything they offer.",
      },
    ],
  },
  {
    id: "sell",
    title: "Listing a book",
    lead: "Listing is free, and we take no commission when a book sells.",
    items: [
      {
        title: "Scan the barcode",
        body: "Scan the ISBN on the back cover and the title, author, publisher, language, page count and cover fill in; you add the price and the condition.",
      },
      {
        title: "Or type it in",
        body: "Searching by name is optional, and you can write every field yourself.",
      },
      {
        title: "Photos",
        body: "Add the cover, the spine and the page edges, and order them with the arrows. The first photo is the cover.",
      },
      {
        title: "Price and listing type",
        body: "For sale, for exchange, or both. An exchange-only copy needs no price.",
      },
      {
        title: "Place",
        body: "Pick the governorate and district, so the buyer knows where the copy is.",
      },
      {
        title: "How buyers reach you",
        body: "A WhatsApp number and a Facebook page are optional. They are saved to your account and shown with every book you list; without them, buyers reach you in Azbakeya messages.",
      },
      {
        title: "Save a draft",
        body: "A draft is yours alone. Publish it from My Listings when the photos are ready.",
      },
      {
        title: "Edit after publishing",
        body: "Any published listing can be edited from My Listings or from its page.",
      },
    ],
  },
  {
    id: "bulk",
    title: "Many books at once",
    lead: "For a shelf rather than a single book.",
    items: [
      {
        title: "Import a sheet",
        body: "A CSV with one row per book, up to 500 rows. The rows are checked before anything is saved, so you see which would fail; the whole sheet lands or nothing does.",
      },
      {
        title: "The template",
        body: "Download it, fill it in Excel, and save it as CSV UTF-8.",
      },
      {
        title: "Add from a photo",
        body: "Photograph a shelf or a pile, and the books it can read come back as a table you review before anything is listed.",
      },
    ],
  },
  {
    id: "listings",
    title: "My Listings",
    lead: "One page for everything you have listed, and where each one stands.",
    items: [
      {
        title: "Your numbers",
        body: "Active listings, saves, listing views and contact requests: how many buyers opened your contact details.",
      },
      {
        title: "A listing's status",
        body: "Draft, active, reserved or sold. Publish a draft, reserve a copy, mark it sold, and put a reserved copy back on sale.",
      },
      {
        title: "Delete",
        body: "A deleted listing leaves the site and drops to the bottom of the list, and you can publish it again.",
      },
      {
        title: "Edit",
        body: "Change the price, the photos or the description from here.",
      },
    ],
  },
  {
    id: "exchanges",
    title: "Book exchanges",
    lead: "Swap a copy you have finished for one you want. A price difference is optional.",
    items: [
      {
        title: "Propose an exchange",
        body: "From any listing open to exchange (or to sale and exchange), pick one of your own books and add a price difference if you want one.",
      },
      {
        title: "Incoming and sent",
        body: "Book exchanges shows what reached you and what you sent; accept, decline or cancel.",
      },
      {
        title: "After an accept",
        body: "Arrange the handover, then mark the exchange complete when it is done.",
      },
    ],
  },
  {
    id: "messages",
    title: "Messages",
    lead: "Buyers' messages about your listings, and your questions about theirs, in one place.",
    items: [
      {
        title: "One conversation per book",
        body: "Each conversation is tied to its book, so you know which copy you are talking about.",
      },
      {
        title: "Sending",
        body: "Write and send, or move to WhatsApp whenever that is easier.",
      },
      {
        title: "Blocking",
        body: "Block someone you do not want to hear from: they cannot start a new conversation, existing ones stay readable, and you can unblock whenever you like.",
      },
    ],
  },
  {
    id: "notifications",
    title: "Notifications",
    lead: "The bell points you at what needs your attention, so it does not get lost in Messages.",
    items: [
      {
        title: "The bell",
        body: "On a computer it opens a short list of the latest notifications; on a phone it opens the notifications page.",
      },
      {
        title: "What lands there",
        body: "A message about one of your listings, an exchange proposal, or a change to a listing.",
      },
      {
        title: "Marking read",
        body: "Mark one or all of them, from the menu or from the notifications page.",
      },
      {
        title: "This page",
        body: "You reach it from the bottom of the bell's menu.",
      },
    ],
  },
  {
    id: "favorites",
    title: "Favorites",
    lead: "A list of the copies you liked, so you can decide after you have finished browsing.",
    items: [
      {
        title: "The heart on every book",
        body: "Saving puts the copy here with its price and place.",
      },
      {
        title: "If a copy changes",
        body: "You see its status if it sold or is no longer available.",
      },
      {
        title: "Removing",
        body: "Take out what you no longer want.",
      },
    ],
  },
  {
    id: "account",
    title: "Your account",
    lead: "Your details, how buyers reach you, and everything you have listed.",
    items: [
      {
        title: "Your profile",
        body: "Your name, phone number, governorate and district, and the WhatsApp number and Facebook page buyers see.",
      },
      {
        title: "Email",
        body: "Confirm your address: that is what lets a password-reset link reach you, and what keeps the account recoverable.",
      },
      {
        title: "Password",
        body: "We email you a link to change it. The link works once and expires in 24 hours.",
      },
      {
        title: "Blocked",
        body: "Who you have blocked, and unblocking, from here.",
      },
      {
        title: "Download your data",
        body: "A copy of everything the account holds: your profile, listings, messages, conversations and notifications, as JSON.",
      },
      {
        title: "Closing the account",
        body: "Your listings leave the market, your contact details are removed, and you are signed out everywhere. It cannot be undone from here.",
      },
    ],
  },
  {
    id: "bookstores",
    title: "For bookstores",
    lead: "A bookstore account adds a page for the shop and its branches.",
    items: [
      {
        title: "Store information",
        body: "The shop's name, description and phone.",
      },
      {
        title: "Branches",
        body: "Add each branch with its street, district, opening hours and phone; buyers see them on your page.",
      },
      {
        title: "The shop's page",
        body: "A public page with the shop's name, everything it offers and its branches.",
      },
      {
        title: "A short address and a code",
        body: "Every shop gets a short address under /s/ and a QR code you can download and print.",
      },
      {
        title: "Plans",
        body: "Larger plans with a shop page are arranged with us directly; payment on the site is not live yet.",
      },
    ],
  },
  {
    id: "language",
    title: "Language",
    lead: "The site is in Arabic and English, and every page has a copy in both.",
    items: [
      {
        title: "Switching",
        body: "The switch at the top takes you to the same page in the other language, not to the home page.",
      },
    ],
  },
];

const NUMBERS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13"];

export default function GuidePage() {
  return (
    <div className="mx-auto max-w-[900px] px-4 py-12 sm:px-6">
      <p className="t-label text-muted">Site guide</p>
      <h1 className={cx(pageTitle, "mt-3")}>How to use Azbakeya</h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-charcoal/85">
        Everything the site does today, and what you do at each step. Every button described here is
        on the site now; nothing here is planned.
      </p>

      <nav aria-label="Contents" className="mt-10 border-t border-brown">
        <ul>
          {SECTIONS.map((section, index) => (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                className="flex items-baseline gap-4 border-b border-rule py-2.5 text-brown-2 transition-colors duration-[140ms] hover:text-brown"
              >
                <span className="t-index">{NUMBERS[index]}</span>
                <span className="text-[13.5px]">{section.title}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {SECTIONS.map((section, index) => (
        <section key={section.id} id={section.id} className="mt-12 scroll-mt-24">
          <div className="flex items-baseline gap-3 border-b border-brown pb-2">
            <span className="t-index">{NUMBERS[index]}</span>
            <h2 className={sectionTitle}>{section.title}</h2>
          </div>
          <p className="mt-3 max-w-2xl text-[14px] leading-relaxed text-charcoal/85">
            {section.lead}
          </p>
          <ul className="mt-4">
            {section.items.map((item) => (
              <li key={item.title} className="border-b border-rule py-3.5">
                <p className="text-[13.5px] font-semibold text-brown">{item.title}</p>
                <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-taupe">{item.body}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="mt-12 border-t border-brown pt-5 text-[13px] leading-relaxed text-taupe">
        Not finding what you need? The{" "}
        <Link href="/en/about" className="font-semibold text-brown underline">
          About page
        </Link>{" "}
        has common questions and how to reach us.
      </p>
    </div>
  );
}
