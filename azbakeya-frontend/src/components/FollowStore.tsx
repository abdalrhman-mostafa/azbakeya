"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { useSession } from "@/components/session";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { count } from "@/lib/i18n/plural";
import { hrefFor } from "@/lib/i18n/locales";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";
import { CheckIcon, PlusIcon } from "@/components/icons";

/**
 * Following a shop, on the shop's own page: one button and the number under it.
 *
 * The number is public and comes from the server render, so a visitor with no JavaScript and a
 * crawler both read it in the HTML. Whether *this* reader follows the shop is only known once the
 * browser asks as them, which is why the button starts as the way to sign in and settles into the
 * real control a moment later - the same shape the contact block on this page uses.
 *
 * Nothing else reads the follows yet: a followed shop does not put its new books anywhere and does
 * not send a notice. The row is real, the count is real, and the button says what it did.
 */
type FollowAnswer = { following: boolean; followerCount: number };

export function FollowStore({
  storeId,
  path,
  followers,
}: {
  storeId: string;
  /** The page the reader is on, so signing in comes back to this shop and not to the home page. */
  path: string;
  /** The count as the server rendered it. */
  followers: number;
}) {
  const locale = useLocale();
  const { user, hydrated } = useSession();
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  const [read, setRead] = useState<{ storeId: string; following: boolean; followers: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signedIn = hydrated && Boolean(user);
  // A shop cannot follow itself, and the API refuses it. Rather than show a button that can only
  // fail, the owner is shown the number alone.
  const mine = signedIn && user?.id === storeId;

  useEffect(() => {
    if (!signedIn || mine) return;
    let live = true;
    apiGet<{ followerCount?: number; following?: boolean }>(`/api/bookstores/${storeId}`)
      .then((profile) => {
        if (!live || !profile) return;
        setRead({
          storeId,
          following: profile.following === true,
          followers: profile.followerCount ?? followers,
        });
      })
      .catch(() => {
        /* The button still works from the server's count; a failed read is not worth a message. */
      });
    return () => {
      live = false;
    };
  }, [signedIn, mine, storeId, followers]);

  // Derived, not stored: a different shop never inherits the previous shop's answer, and a reader
  // who signs out falls back to the count the server rendered.
  const state = read && read.storeId === storeId ? read : null;
  const following = state?.following ?? false;
  const total = state?.followers ?? followers;

  const totalText =
    total === 0
      ? tr("follow.none")
      : count(total, {
          one: tr("follow.one"),
          two: tr("follow.two"),
          few: tr("follow.few"),
          many: tr("follow.many"),
        });

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const answer = await apiMutate<FollowAnswer>(
        `/api/bookstores/${storeId}/follow`,
        following ? "DELETE" : "PUT",
      );
      setRead({ storeId, following: answer.following, followers: answer.followerCount });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : tr("follow.error"));
    } finally {
      setBusy(false);
    }
  }

  const countLine = (
    <p className="t-meta text-muted" aria-live="polite">
      {totalText}
    </p>
  );

  // Signed out: the control is the way in, and it comes back to this page. The number is already
  // above it, so a visitor can see that the shop is followed before they have an account.
  if (!signedIn) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link
          href={hrefFor(locale, `/login?next=${encodeURIComponent(path)}`)}
          title={tr("follow.signIn")}
          className={cx(pillBase, pillSize.md, pill.slate)}
        >
          <PlusIcon size={16} />
          {tr("follow.button")}
        </Link>
        {countLine}
      </div>
    );
  }

  if (mine) return countLine;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={following}
        aria-busy={busy}
        title={following ? tr("follow.followingHint") : tr("follow.buttonHint")}
        className={cx(pillBase, pillSize.md, following ? pill.outline : pill.slate)}
      >
        {following ? <CheckIcon size={16} /> : <PlusIcon size={16} />}
        {following ? tr("follow.following") : tr("follow.button")}
      </button>
      {countLine}
      {error && (
        <p className="t-meta w-full text-accent" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
