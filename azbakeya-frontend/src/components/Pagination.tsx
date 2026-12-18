import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { buildQuery, type BrowseParams } from "@/lib/browse";
import { cx } from "@/lib/ui";

export function Pagination({
  params,
  page,
  totalPages,
}: {
  params: BrowseParams;
  page: number;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);
  const linkClass =
    "flex size-10 items-center justify-center text-[12.5px] tabular-nums transition-colors duration-[140ms] ease-out";

  return (
    <nav
      aria-label="Pagination"
      className="mt-10 flex items-center justify-center gap-1.5"
    >
      {page > 1 ? (
        <Link
          href={`/browse${buildQuery(params, { page: String(page - 1) })}`}
          aria-label="Previous page"
          className={cx(linkClass, "text-brown-2 hover:text-brown")}
        >
          <ChevronLeftIcon size={17} />
        </Link>
      ) : (
        <span className={cx(linkClass, "text-muted/40")} aria-hidden="true">
          <ChevronLeftIcon size={17} />
        </span>
      )}

      {pages.map((number) => (
        <Link
          key={number}
          href={`/browse${buildQuery(params, { page: String(number) })}`}
          aria-current={number === page ? "page" : undefined}
          className={cx(
            linkClass,
            number === page
              ? "border-b border-accent font-semibold text-accent"
              : "text-brown-2 hover:text-brown",
          )}
        >
          {number}
        </Link>
      ))}

      {page < totalPages ? (
        <Link
          href={`/browse${buildQuery(params, { page: String(page + 1) })}`}
          aria-label="Next page"
          className={cx(linkClass, "text-brown-2 hover:text-brown")}
        >
          <ChevronRightIcon size={17} />
        </Link>
      ) : (
        <span className={cx(linkClass, "text-muted/40")} aria-hidden="true">
          <ChevronRightIcon size={17} />
        </span>
      )}
    </nav>
  );
}
