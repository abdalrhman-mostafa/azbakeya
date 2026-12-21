import Link from "next/link";
import { Wordmark } from "@/components/Wordmark";

const COLUMNS = [
  {
    title: "Marketplace",
    links: [
      { label: "Browse Books", href: "/browse" },
      { label: "Sell a Book", href: "/sell" },
      { label: "Bookstores", href: "/browse?sellerType=Bookstore" },
      { label: "Plans for bookstores", href: "/plans" },
      { label: "Book exchanges", href: "/exchanges" },
    ],
  },
  {
    title: "About Azbakeya",
    links: [
      { label: "About Us", href: "/about" },
      { label: "Contact Us", href: "/about#contact" },
      { label: "Help Center", href: "/about#help" },
      { label: "Trust and safety", href: "/about#trust" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms of Service", href: "/about#terms" },
      { label: "Privacy Policy", href: "/about#privacy" },
      { label: "Listing rules", href: "/about#rules" },
      { label: "Report a listing", href: "/about#trust" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-rule-2">
      <div className="mx-auto grid max-w-[var(--shell)] gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-4 max-w-64 text-[13px] leading-relaxed text-brown-2">
            Give Books a Second Life. Egypt&rsquo;s archive of pre-loved books, kept by the
            people who read them.
          </p>
          <p className="mt-4 max-w-64 border-t border-rule pt-3 text-[11px] leading-relaxed text-muted">
            Sellers set their own prices. Azbakeya takes no commission on a sale and never
            changes a seller&rsquo;s price.
          </p>
        </div>

        {COLUMNS.map((column) => (
          <div key={column.title}>
            <h2 className="lbl">{column.title}</h2>
            <ul className="mt-3 space-y-1">
              {column.links.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    className="flex min-h-9 items-center text-[12px] text-brown-2 transition-colors duration-[140ms] ease-out hover:text-brown"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-rule">
        <div className="mx-auto flex max-w-[var(--shell)] flex-col gap-2 px-4 py-5 text-[0.8125rem] tracking-[0.14em] uppercase text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© 2026 Azbakeya · Give Books a Second Life.</p>
          {/* the colophon */}
          <p className="normal-case tracking-[0.04em]">
            Set in Fraunces and Aref Ruqaa, Cairo.
          </p>
          <ul className="flex flex-wrap items-center gap-5">
            {[
              { label: "Facebook", href: "https://facebook.com/example.azbakeya" },
              { label: "Instagram", href: "https://instagram.com/example.azbakeya" },
              { label: "WhatsApp", href: "https://wa.me/201000000000" },
            ].map((item) => (
              <li key={item.label}>
                <a
                  href={item.href}
                  rel="noreferrer noopener"
                  target="_blank"
                  className="transition-colors duration-[140ms] hover:text-brown"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
