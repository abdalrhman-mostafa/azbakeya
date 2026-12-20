"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { cx } from "@/lib/ui";

/**
 * The search form, in the two shapes the archive uses. On a phone it is a bordered box with the
 * button attached to its right edge, because it is the page's first control there and a hairline
 * underline reads as decoration. From 640px up it keeps the ruled underline the desk layout was
 * built around. One form, one input, so a submit behaves the same at every width.
 */
export function SearchBar({
  defaultValue = "",
  placeholder = "Search by book title, author, or ISBN",
  size = "lg",
  label,
  className,
}: {
  defaultValue?: string;
  placeholder?: string;
  size?: "md" | "lg";
  /** Phone only: a small caption above the field. The desk layout keeps the inline hint instead. */
  label?: string;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const router = useRouter();
  // The phone's box is narrower than the desk's rule, so it asks the question in fewer words. Set
  // after mount and never on the server, so the desk keeps the placeholder it has always shown.
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const apply = () => setCompact(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = value.trim();
    router.push(q ? `/browse?q=${encodeURIComponent(q)}` : "/browse");
  }

  return (
    <form
      onSubmit={submit}
      role="search"
      className={cx("flex items-stretch gap-0 sm:items-end sm:gap-3", className)}
    >
      <div
        className={cx(
          "flex min-w-0 flex-1 flex-col justify-center border border-brown bg-cream-2 px-3.5",
          "sm:flex-row sm:items-end sm:justify-between sm:gap-3 sm:border-x-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:pb-2",
          size === "lg" ? "h-[58px] sm:h-auto" : "h-[52px] sm:h-auto",
        )}
      >
        {label && (
          <span
            aria-hidden="true"
            className="block text-[9px] leading-none tracking-[0.2em] uppercase text-muted sm:hidden"
          >
            {label}
          </span>
        )}
        <label htmlFor="azbakeya-search" className="sr-only">
          Search books by title, author or ISBN
        </label>
        <input
          id="azbakeya-search"
          name="q"
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={compact ? "Title, author or ISBN" : placeholder}
          autoComplete="off"
          spellCheck={false}
          className={cx(
            "min-w-0 flex-1 bg-transparent text-brown placeholder:text-muted focus:outline-none",
            // 16px on a phone, so iOS does not zoom the page when the field takes focus
            size === "lg"
              ? "h-6 text-[16px] sm:h-8 sm:text-[13px]"
              : "h-6 text-[15px] sm:h-7 sm:text-[12.5px]",
          )}
        />
        <span
          aria-hidden="true"
          className="hidden shrink-0 text-[8.5px] tracking-[0.2em] uppercase text-rule-2 sm:block"
        >
          Title · Author · ISBN
        </span>
      </div>
      <button
        type="submit"
        className={cx(
          "inline-flex shrink-0 items-center justify-center gap-2.5 bg-brown px-4 text-[10px] font-medium tracking-[0.22em] uppercase text-cream-2 transition-colors duration-[140ms] ease-out hover:bg-brown-2 active:translate-y-px sm:px-5",
          size === "lg" ? "h-[58px] sm:h-11" : "h-[52px] sm:h-11",
        )}
      >
        Search
        <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
