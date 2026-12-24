"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/session";
import { apiGet, apiMutate } from "@/lib/api";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import {
  currentSubscription,
  permission,
  pushSupported,
  subscribeToPush,
  subscriptionJson,
  unsubscribeFromPush,
} from "@/lib/push";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * The one place the site asks to put a notification on this device.
 *
 * It is a row, not a banner and not a modal: it sits under the list it is about, it is asked once,
 * and it can be answered with the same button it was offered with. Nothing happens on page load
 * except a read of the reader's own switch and of the browser's permission, because a permission
 * prompt that appears without a click is refused by the browser and disliked by everyone.
 *
 * Four states are visible and one is not. The offer appears only when the account's push switch is
 * on and the browser has not been asked yet. A browser that said no gets a sentence about where to
 * undo it, because a permission that was revoked later has to be explained, not silently dropped.
 * A device that is already subscribed gets the way out.
 */
type View = "checking" | "hidden" | "offer" | "on" | "blocked" | "busy" | "failed";

interface Preferences {
  preferences: { pushEnabled: boolean };
}

export function PushOptIn({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const locale = useLocale();
  const { user, hydrated } = useSession();
  const [view, setView] = useState<View>("checking");

  const decide = useCallback(async () => {
    if (!vapidPublicKey || !pushSupported()) {
      setView("hidden");
      return;
    }

    const answer = permission();
    if (answer === "unsupported") {
      setView("hidden");
      return;
    }
    if (answer === "denied") {
      setView("blocked");
      return;
    }

    // The account's switch decides whether this row exists at all. Push is its own preference: it
    // is not the in-app list, and turning the list off is not turning this off.
    const preferences = await apiGet<Preferences>("/api/notifications/preferences");
    if (!preferences?.preferences.pushEnabled) {
      setView("hidden");
      return;
    }

    if (answer === "granted") {
      // Permission can outlive the subscription: the reader may have cleared site data, or the
      // browser may have dropped it. Ask the browser rather than trusting the permission alone.
      const subscription = await currentSubscription().catch(() => null);
      setView(subscription ? "on" : "offer");
      return;
    }

    setView("offer");
  }, [vapidPublicKey]);

  useEffect(() => {
    if (!hydrated || !user) {
      setView("hidden");
      return;
    }
    void decide();
  }, [hydrated, user, decide]);

  const turnOn = useCallback(async () => {
    if (!vapidPublicKey) return;
    setView("busy");
    try {
      const subscription = await subscribeToPush(vapidPublicKey);
      if (!subscription) {
        // The reader dismissed the prompt, or the browser refused. Re-read the permission: a
        // dismissal leaves it undecided, a refusal leaves it denied, and the two look different.
        setView(permission() === "denied" ? "blocked" : "offer");
        return;
      }

      await apiMutate("/api/notifications/push-tokens", "POST", {
        platform: "WEB",
        deviceToken: subscriptionJson(subscription),
      });
      setView("on");
    } catch {
      setView("failed");
    }
  }, [vapidPublicKey]);

  const turnOff = useCallback(async () => {
    setView("busy");
    try {
      const token = await unsubscribeFromPush();
      if (token) {
        await apiMutate(
          `/api/notifications/push-tokens/${encodeURIComponent(token)}`,
          "DELETE",
        );
      }
      setView("offer");
    } catch {
      setView("failed");
    }
  }, []);

  if (view === "hidden" || view === "checking") return null;

  return (
    <div className="mt-4 border border-rule bg-cream-2 px-4 py-3.5">
      <p className="text-[9.5px] font-medium tracking-[0.2em] uppercase text-muted">
        {t(locale, "push.title")}
      </p>

      {view === "blocked" ? (
        <p className="mt-2 text-[13px] leading-relaxed text-brown-2">{t(locale, "push.blocked")}</p>
      ) : (
        <>
          <p className="mt-2 text-[13px] leading-relaxed text-brown-2">
            {view === "on" ? t(locale, "push.on") : t(locale, "push.offer")}
          </p>

          <div className="mt-3 flex items-center gap-3">
            {view === "on" ? (
              <button
                type="button"
                onClick={() => void turnOff()}
                className={cx(pillBase, pillSize.sm, pill.oatmeal)}
              >
                {t(locale, "push.turnOff")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void turnOn()}
                disabled={view === "busy"}
                className={cx(pillBase, pillSize.sm, pill.outline)}
              >
                {view === "busy" ? t(locale, "push.turningOn") : t(locale, "push.turnOn")}
              </button>
            )}

            {view === "failed" && (
              <span className="text-[12.5px] text-taupe" role="status">
                {t(locale, "push.error")}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
