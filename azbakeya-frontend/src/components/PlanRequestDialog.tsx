"use client";

import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/Modal";
import { apiMutate } from "@/lib/api";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * A shop asking for a plan.
 *
 * The button on a plan card used to be a link to the register form, which recorded nothing: the
 * shop made an account, stayed on the free ceiling, and nobody knew it had asked. This asks the
 * three things the request needs - the shop's name, how to reach it, and which tier - and says
 * plainly what happens next.
 *
 * What it must never read like is a purchase. There is no checkout on the site yet, nothing is
 * charged here, and the confirmation says so in as many words.
 */
export function PlanRequestDialog({
  planCode,
  planName,
  onClose,
}: {
  planCode: string | null;
  planName: string;
  onClose: () => void;
}) {
  const locale = useLocale();
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);
  const [shopName, setShopName] = useState("");
  const [contact, setContact] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<null | { repeat: boolean }>(null);

  const ready = shopName.trim().length >= 2 && contact.trim().length >= 5;

  return (
    <Modal
      open
      onClose={onClose}
      title={tr("plans.request.title")}
      description={planName}
      size="sm"
    >
      {sent ? (
        <div className="space-y-3">
          <p className="text-[13.5px] leading-relaxed text-charcoal">{tr("plans.request.done")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" onClick={onClose} className={cx(pillBase, pillSize.md, pill.accent)}>
              {tr("plans.request.close")}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready || sending) return;
            setError(null);
            setSending(true);
            apiMutate<{ repeat: boolean }>("/api/plan-requests", "POST", {
              shopName: shopName.trim(),
              contact: contact.trim(),
              planCode,
              note: note.trim() || null,
            })
              .then((body) => setSent({ repeat: Boolean(body?.repeat) }))
              .catch(() => setError(tr("plans.request.failed")))
              .finally(() => setSending(false));
          }}
        >
          <label className="block">
            <span className={label}>{tr("plans.request.shop")}</span>
            <input
              className={field}
              value={shopName}
              onChange={(event) => setShopName(event.target.value)}
              autoComplete="organization"
              maxLength={120}
            />
          </label>
          <label className="block">
            <span className={label}>{tr("plans.request.contact")}</span>
            <input
              className={field}
              value={contact}
              onChange={(event) => setContact(event.target.value)}
              autoComplete="tel"
              maxLength={120}
            />
          </label>
          <label className="block">
            <span className={label}>{tr("plans.request.note")}</span>
            <input
              className={field}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
            />
          </label>
          {error && <p className="text-[12px] text-coral">{error}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={!ready || sending}
              className={cx(pillBase, pillSize.md, pill.accent)}
            >
              {sending ? tr("plans.request.sending") : tr("plans.request.send")}
            </button>
            <button type="button" onClick={onClose} className={cx(pillBase, pillSize.md, pill.outline)}>
              {tr("plans.request.cancel")}
            </button>
          </div>
          {/* A plan needs an account eventually, and the console grants by account, so the shop
              that has none yet gets the way to make one without leaving the dialog. */}
          <p className="pt-1 text-[11.5px] leading-relaxed text-muted">
            {tr("plans.request.accountNote")}{" "}
            <Link
              href={hrefFor(locale, "/register?type=bookstore")}
              className="underline decoration-rule-2 underline-offset-2 hover:text-brown"
            >
              {tr("plans.request.accountLink")}
            </Link>
          </p>
        </form>
      )}
    </Modal>
  );
}
