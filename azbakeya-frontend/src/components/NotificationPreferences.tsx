"use client";

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiMutate } from "@/lib/api";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { cx, sectionTitle } from "@/lib/ui";

/**
 * What reaches this person, and where. The API has stored these switches since the notifications
 * table was written; this is the screen that lets a person change them.
 *
 * Both switches are saved together because the API takes the whole set: the two this screen does
 * not show are read first and sent back untouched, so opening this page never quietly changes the
 * in-app list or the WhatsApp setting.
 */
interface Preferences {
  inAppEnabled: boolean;
  pushEnabled: boolean;
  emailEnabled: boolean;
  whatsappAlertsEnabled: boolean;
  /** A new book from a shop this reader follows. Its own switch: the follow is the choice. */
  newListingEnabled: boolean;
}

type SaveState = "idle" | "saving" | "saved" | "failed";

export function NotificationPreferences({ pushAvailable = true }: { pushAvailable?: boolean } = {}) {
  const locale = useLocale();
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [state, setState] = useState<SaveState>("idle");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const answer = await apiGet<{ preferences: Preferences }>("/api/notifications/preferences");
      if (!cancelled) setPreferences(answer?.preferences ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const save = useCallback(
    async (patch: Partial<Preferences>) => {
      if (!preferences) return;
      const next = { ...preferences, ...patch };
      // Optimistic: a switch that snaps back on every click feels broken. A failure puts the old
      // value back and says so.
      setPreferences(next);
      setState("saving");
      try {
        await apiMutate("/api/notifications/preferences", "PUT", {
          inAppEnabled: next.inAppEnabled,
          pushEnabled: next.pushEnabled,
          emailEnabled: next.emailEnabled,
          whatsappAlertsEnabled: next.whatsappAlertsEnabled,
          newListingEnabled: next.newListingEnabled,
        });
        setState("saved");
      } catch {
        setPreferences(preferences);
        setState("failed");
      }
    },
    [preferences],
  );

  if (!preferences) return null;

  return (
    <section className="mt-10 border-t border-rule pt-6">
      <h2 className={sectionTitle}>{t(locale, "prefs.title")}</h2>
      <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-taupe">{t(locale, "prefs.lead")}</p>

      <div className="mt-4 border border-rule bg-cream-2">
        {/* With no VAPID key on the site there is nothing to subscribe to, so the switch is not
            offered at all: an on switch that cannot put a notification on any device is a lie told
            in the shape of a control. The row stays, saying why. */}
        {pushAvailable ? (
          <Row
            label={t(locale, "prefs.push")}
            hint={t(locale, "prefs.pushHint")}
            on={preferences.pushEnabled}
            onToggle={() => void save({ pushEnabled: !preferences.pushEnabled })}
          />
        ) : (
          <Row
            label={t(locale, "prefs.push")}
            hint={t(locale, "prefs.pushUnavailable")}
            on={false}
            unavailable
          />
        )}
        <Row
          label={t(locale, "prefs.newListing")}
          hint={t(locale, "prefs.newListingHint")}
          on={preferences.newListingEnabled}
          onToggle={() => void save({ newListingEnabled: !preferences.newListingEnabled })}
          divided
        />
        <Row
          label={t(locale, "prefs.email")}
          hint={t(locale, "prefs.emailHint")}
          on={preferences.emailEnabled}
          onToggle={() => void save({ emailEnabled: !preferences.emailEnabled })}
          divided
        />
      </div>

      <p className="mt-2 min-h-4 text-[12.5px] text-taupe" role="status" aria-live="polite">
        {state === "saving"
          ? t(locale, "prefs.saving")
          : state === "saved"
            ? t(locale, "prefs.saved")
            : state === "failed"
              ? t(locale, "prefs.error")
              : ""}
      </p>
    </section>
  );
}

function Row({
  label,
  hint,
  on,
  onToggle,
  divided = false,
  unavailable = false,
}: {
  label: string;
  hint: string;
  on: boolean;
  onToggle?: () => void;
  divided?: boolean;
  /** No control at all: the thing this row switches is not offered on this site right now. */
  unavailable?: boolean;
}) {
  const locale = useLocale();
  return (
    <div
      className={cx(
        "flex items-start justify-between gap-4 px-4 py-3.5",
        divided && "border-t border-rule",
      )}
    >
      <div className="min-w-0">
        <p className="text-[13.5px] font-semibold text-charcoal">{label}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">{hint}</p>
      </div>

      {unavailable ? (
        <span className="mt-1 shrink-0 text-[11px] tracking-[0.14em] uppercase text-muted">
          {t(locale, "prefs.unavailableTag")}
        </span>
      ) : (
      /* A switch, not a checkbox: it takes effect the moment it moves, and it says so out loud. */
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={onToggle}
        className={cx(
          "relative mt-1 h-6 w-11 shrink-0 rounded-none border transition-colors duration-[140ms] ease-out",
          on ? "border-brown bg-brown" : "border-rule-2 bg-cream",
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            "absolute top-1/2 size-4 -translate-y-1/2 bg-cream-2 transition-[left,right] duration-[140ms] ease-out",
            on ? "left-6" : "left-1",
          )}
        />
      </button>
      )}
    </div>
  );
}
