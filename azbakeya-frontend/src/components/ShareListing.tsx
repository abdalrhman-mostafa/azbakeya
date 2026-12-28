"use client";

import { useState } from "react";
import { FacebookMark, WhatsAppMark } from "@/components/brand-icons";
import { CheckIcon } from "@/components/icons";
import type { BookListing } from "@/data/types";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { SITE_URL } from "@/lib/seo";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { listingTitle } from "@/lib/listing-title";

/** The copy glyph, drawn here because the icon set has no clipboard and one button is not a set. */
function CopyMark({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="9" y="9" width="11" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15 6.5V5.2A1.7 1.7 0 0 0 13.3 3.5H5.7A1.7 1.7 0 0 0 4 5.2v8.6a1.7 1.7 0 0 0 1.7 1.7h1.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Three ways to send a book to someone, in the order they are actually used in Egypt: WhatsApp to a
 * person or a group, Facebook, and the message on the clipboard.
 *
 * WhatsApp takes the words, because wa.me carries them. Facebook does not: the share dialog takes a
 * link and nothing else, and a site cannot post into a group on anyone's behalf. So that button
 * copies the message first and then opens Facebook, and the line under the row says so instead of
 * pretending the post is written for them.
 */
export function ShareListing({ book }: { book: BookListing }) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [copied, setCopied] = useState(false);

  const ar = locale === "ar";
  const url = `${SITE_URL}${ar ? "" : "/en"}/books/${book.id}`;
  const title = listingTitle(ar ? book.titleAr || book.title : book.title, ar ? "ar" : "en");
  const price =
    book.priceEgp === null
      ? ar
        ? "للتبادل"
        : "exchange"
      : ar
        ? `${book.priceEgp} جنيهًا`
        : `${book.priceEgp} EGP`;
  const message = `${title} — ${price}\n${url}`;

  const whatsapp = `https://wa.me/?text=${encodeURIComponent(message)}`;
  const facebook = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;

  async function copyMessage(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(message);
      return true;
    } catch {
      // A browser that refuses the clipboard API still has the old selection path.
      try {
        const area = document.createElement("textarea");
        area.value = message;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
        return true;
      } catch {
        return false;
      }
    }
  }

  function flash() {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2400);
  }

  async function onCopy() {
    if (await copyMessage()) flash();
  }

  async function onFacebook() {
    // Facebook ignores any text handed to the dialog, so the message goes to the clipboard and the
    // reader pastes it into the group. The hint under the row is the instruction.
    if (await copyMessage()) flash();
    window.open(facebook, "_blank", "noopener,noreferrer");
  }

  return (
    <section className="mt-8 border-t border-rule-2 pt-5">
      <p className="t-label text-muted">{tr("share.label")}</p>

      <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
        <a
          href={whatsapp}
          target="_blank"
          rel="noreferrer noopener"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full sm:w-auto")}
        >
          <WhatsAppMark size={17} />
          {tr("share.whatsapp")}
        </a>

        <button
          type="button"
          onClick={onFacebook}
          className={cx(pillBase, pillSize.md, pill.outline, "w-full sm:w-auto")}
        >
          <FacebookMark size={17} />
          {tr("share.facebook")}
        </button>

        <button
          type="button"
          onClick={onCopy}
          aria-live="polite"
          className={cx(pillBase, pillSize.md, pill.outline, "w-full sm:w-auto")}
        >
          {copied ? <CheckIcon size={17} /> : <CopyMark />}
          {copied ? tr("share.copied") : tr("share.copy")}
        </button>
      </div>

      <p className="t-meta mt-3 text-muted">{tr("share.hint")}</p>
    </section>
  );
}
