import type { Metadata } from "next";
import Link from "next/link";
import { BookmarkIcon } from "@/components/icons";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The page you asked for is not here. Browse the books that are.",
};

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <span className="flex size-14 items-center justify-center rounded-none bg-coral/12">
        <BookmarkIcon size={26} className="text-coral" />
      </span>
      <h1 className="t-display-xl mt-6 text-brown">
        This page is off the shelf
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed text-taupe">
        The listing may have been sold, hidden by its seller, or the link may be
        wrong. Browse what is available right now.
      </p>
      <Link
        href="/en/browse"
        className={cx(pillBase, pillSize.lg, pill.lavender, "mt-6")}
      >
        Browse Books
      </Link>
    </div>
  );
}
