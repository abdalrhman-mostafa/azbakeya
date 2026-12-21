"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { cx } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { browseBase } from "@/lib/i18n/locales";

/**
 * The search form, in the two shapes the archive uses. On a phone it is a bordered box with the
 * button attached to its right edge, because it is the page's first control there and a hairline
 * underline reads as decoration. From 640px up it keeps the ruled underline the desk layout was
 * built around. One form, one input, so a submit behaves the same at every width.
 */
export function SearchBar({
  defaultValue = "",
  placeholder,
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
  const locale = useLocale();
  const pathname = usePathname();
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
    router.push(q ? `${browseBase(pathname)}?q=${encodeURIComponent(q)}` : browseBase(pathname));
  }

  return (
    <form
      onSubmit={submit}
      role="search"
      className={cx("flex items-stretch gap-0 sm:items-end sm:gap-3", className)}
    >
      <div
        className={cx(
          // the phone's box is sized by its own padding, not a fixed height: a phone that renders type
          // larger than this machine does must not push the caption into the top border
          "flex min-w-0 flex-1 flex-col justify-center border border-brown bg-cream-2 px-3.5 py-2",
          "sm:flex-row sm:items-end sm:justify-between sm:gap-3 sm:border-x-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0 sm:pb-2",
          size === "lg" ? "min-h-[58px] sm:min-h-0" : "min-h-[52px] sm:min-h-0",
        )}
      >
        {label && (
          <span
            aria-hidden="true"
            className="mb-1 block text-[9px] leading-[1.15] tracking-[0.2em] uppercase text-muted sm:hidden"
          >
            {label}
          </span>
        )}
        <label htmlFor="azbakeya-search" className="sr-only">
          {t(locale, "search.label")}
        </label>
        <input
          id="azbakeya-search"
          name="q"
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={compact ? t(locale, "browse.searchPlaceholderShort") : (placeholder ?? t(locale, "browse.searchPlaceholder"))}
          autoComplete="off"
          spellCheck={false}
          className={cx(
            "min-w-0 flex-1 bg-transparent text-brown placeholder:text-muted focus:outline-none",
            // 16px on a phone, so iOS does not zoom the page when the field takes focus
            size === "lg"
              ? "h-6 text-[16px] sm:h-8 sm:text-[13px]"
              : "h-6 text-[16px] sm:h-7 sm:text-[12.5px]",
          )}
        />
        <span
          aria-hidden="true"
          className="hidden shrink-0 text-[8.5px] tracking-[0.2em] uppercase text-rule-2 sm:block"
        >
          {t(locale, "search.hint")}
        </span>
      </div>
      <button
        type="submit"
        className={cx(
          "inline-flex shrink-0 items-center justify-center gap-2.5 self-stretch bg-brown px-4 text-[10px] font-medium tracking-[0.22em] uppercase text-cream-2 transition-colors duration-[140ms] ease-out hover:bg-brown-2 active:translate-y-px sm:self-auto sm:h-11 sm:px-5",
        )}
      >
        {t(locale, "search.button")}
        <span aria-hidden="true">{locale === "ar" ? "←" : "→"}</span>
      </button>
    </form>
  );
}
