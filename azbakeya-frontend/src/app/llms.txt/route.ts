import { NextResponse } from "next/server";

const BODY = `# Azbakeya

> Egypt's second-hand book marketplace. Free to list, zero commission, direct buyer-to-seller contact.

## What this site is
Azbakeya is an online market for pre-loved and used books in Egypt, modeled after Cairo's historic Al-Azbakeya book market. Both individual readers and local bookstores list books in Arabic, English, French, and German.

## What a listing is
Each listing represents a specific copy (or bookstore stock) offered for Sale, Exchange, or Sale/Exchange. Sellers set their own prices in EGP and Azbakeya never alters them.

## Where listings live
- Arabic home (default): https://azbakeya.com/
- English home: https://azbakeya.com/en
- Arabic catalogue browse: https://azbakeya.com/browse
- English catalogue browse: https://azbakeya.com/en/browse
- Genre filter example: https://azbakeya.com/browse?genre=Fiction
- Book detail page: https://azbakeya.com/books/{id} (English: https://azbakeya.com/en/books/{id})
- Bookstore/seller profile: https://azbakeya.com/sellers/{id} (English: https://azbakeya.com/en/sellers/{id})
- Sitemap: https://azbakeya.com/sitemap.xml

## How to read a book page
Each book page shows:
- Title, author, and optional ISBN / edition / publisher / page count
- Copy condition (New, Like New, Good, Acceptable)
- Listing type (For Sale, Exchange, Sale or Exchange) and price in EGP (if for sale)
- Seller name, type (Individual or Bookstore), and city/district
- Direct contact affordance (WhatsApp or in-site message for signed-in users)

## What is not for sale
- Azbakeya does not process payments or act as a merchant of record.
- No digital ebooks, pirated copies, or paid verification badges are sold.
- Removed, sold, expired, or draft listings are unavailable for purchase.
`;

export function GET() {
  return new NextResponse(BODY, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
