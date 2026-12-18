"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { cx } from "@/lib/ui";

export function SearchBar({
  defaultValue = "",
  placeholder = "Search by book title, author, or ISBN",
  size = "lg",
  className,
}: {
  defaultValue?: string;
  placeholder?: string;
  size?: "md" | "lg";
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const router = useRouter();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = value.trim();
    router.push(q ? `/browse?q=${encodeURIComponent(q)}` : "/browse");
  }

  return (
    <form onSubmit={submit} role="search" className={cx("flex items-end gap-3", className)}>
      <div className="flex min-w-0 flex-1 items-end justify-between gap-3 border-b border-brown pb-2">
        <label htmlFor="azbakeya-search" className="sr-only">
          Search books by title, author or ISBN
        </label>
        <input
          id="azbakeya-search"
          name="q"
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className={cx(
            "min-w-0 flex-1 bg-transparent text-brown placeholder:text-muted focus:outline-none",
            size === "lg" ? "h-8 text-[13px]" : "h-7 text-[12.5px]",
          )}
        />
        <span aria-hidden="true" className="hidden shrink-0 text-[8.5px] tracking-[0.2em] uppercase text-rule-2 sm:block">
          Title · Author · ISBN
        </span>
      </div>
      <button
        type="submit"
        className="inline-flex h-11 shrink-0 items-center gap-2.5 bg-brown px-5 text-[10px] font-medium tracking-[0.22em] uppercase text-cream-2 transition-colors duration-[140ms] ease-out hover:bg-brown-2 active:translate-y-px"
      >
        Search
        <span aria-hidden="true">→</span>
      </button>
    </form>
  );
}
