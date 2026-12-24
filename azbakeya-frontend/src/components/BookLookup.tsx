"use client";

import { useState } from "react";
import type { BookCandidate } from "@/app/lookup/books/route";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * Type the title, see what the catalogue knows, pick the right one.
 *
 * The list is a suggestion box, not an answer: three volumes of one series share a name, and the
 * seller is looking at the book. So nothing is selected for them, nothing is filled in until they
 * tap a result, and a search that finds nothing says so and leaves the form exactly as it was.
 */
export function BookLookup({
  onPick,
  heading,
}: {
  onPick: (candidate: BookCandidate) => void;
  /** What the box is for. The sell form uses it only to fetch a cover, so it says so. */
  heading?: string;
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);

  const [query, setQuery] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "done" | "empty">("idle");
  const [results, setResults] = useState<BookCandidate[]>([]);

  async function search() {
    const text = query.trim();
    if (text.length < 2) return;
    setState("loading");
    try {
      const response = await fetch(`/lookup/books?q=${encodeURIComponent(text)}`);
      const body = (await response.json()) as { results?: BookCandidate[] };
      const found = body.results ?? [];
      setResults(found);
      setState(found.length > 0 ? "done" : "empty");
    } catch {
      setResults([]);
      setState("empty");
    }
  }

  return (
    <div className="border border-rule bg-cream-2 p-4">
      <p className={label}>{heading ?? tr("lookup.title")}</p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void search();
            }
          }}
          placeholder={tr("lookup.placeholder")}
          aria-label={tr("lookup.title")}
          className={cx(field, "flex-1")}
        />
        <button
          type="button"
          onClick={() => void search()}
          disabled={state === "loading" || query.trim().length < 2}
          className={cx(pillBase, pillSize.md, pill.outline, "shrink-0")}
        >
          {state === "loading" ? tr("lookup.searching") : tr("lookup.search")}
        </button>
      </div>

      <p className="t-meta mt-2 text-muted">{tr("lookup.hint")}</p>

      {state === "empty" && <p className="t-meta mt-3 text-brown-2">{tr("lookup.none")}</p>}

      {state === "done" && (
        <div className="mt-3">
          <p className={label}>{tr("lookup.pick")}</p>
          <ul className="mt-1 divide-y divide-rule border-y border-rule">
            {results.map((candidate, index) => (
              <li key={`${candidate.title}-${index}`}>
                <button
                  type="button"
                  onClick={() => onPick(candidate)}
                  className="flex w-full items-center gap-3 py-2.5 text-start transition-colors duration-[140ms] hover:bg-cream"
                >
                  <span className="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden border border-rule-2 bg-plate">
                    {candidate.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={candidate.coverUrl.startsWith("/") ? candidate.coverUrl : `/covers/remote?u=${encodeURIComponent(candidate.coverUrl)}`} alt="" width={40} height={56} loading="lazy" className="h-full w-full object-cover" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-brown">{candidate.title}</span>
                    <span className="t-meta block truncate text-brown-2">
                      {[candidate.author, candidate.year].filter(Boolean).join(" · ") || tr("lookup.unknownAuthor")}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
