import Link from "next/link";
import { BookCover } from "@/components/BookCover";
import type { BookListing } from "@/data/types";

/**
 * One line of the catalogue index: a number column, a 2:3 thumbnail at 96px, title and author,
 * condition, and the price right-aligned in tabular figures. Rules, not cards, so forty of them
 * read as a list you scan down. On a phone the price drops under the title.
 */
export function BookRow({
  book,
  index,
  viewId,
}: {
  book: BookListing;
  index?: number;
  /** The view-transition name, so the cover travels between the list and the grid. */
  viewId?: string;
}) {
  const number = typeof index === "number" ? String(index + 1).padStart(3, "0") : "";
  const price =
    book.priceEgp === null ? (
      <p className="t-label text-brown-2">Swap</p>
    ) : (
      <p className="t-price text-brown">
        {book.priceAsEntered}
        <span className="t-label ml-1 align-baseline text-muted">EGP</span>
      </p>
    );

  return (
    <Link href={`/books/${book.id}`} className="book-row group">
      <span className="t-index self-start pt-1">{number}</span>

      <div style={viewId ? { viewTransitionName: viewId } : undefined}>
        <BookCover
          tone={book.plateTone}
          title={book.title}
          titleAr={book.titleAr}
          author={book.author}
          authorAr={book.authorAr}
          coverUrl={book.coverUrl}
          isbn={book.isbn}
          size="sm"
        />
      </div>

      <div className="min-w-0">
        <p className="t-h3 text-brown">
          <span className="link-draw">{book.title}</span>
        </p>
        <p className="t-meta mt-1 truncate text-muted">
          {book.author}
          {book.publisher ? ` · ${book.publisher}` : ""}
        </p>
        <p className="t-meta mt-1 text-muted md:hidden">
          {[book.condition, book.district].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-1.5 md:hidden">{price}</div>
      </div>

      <p className="t-label hidden text-muted md:block">{book.condition}</p>

      <div className="hidden whitespace-nowrap text-right md:block">
        {price}
        <p className="t-label mt-1 truncate text-muted">{book.district}</p>
      </div>
    </Link>
  );
}
