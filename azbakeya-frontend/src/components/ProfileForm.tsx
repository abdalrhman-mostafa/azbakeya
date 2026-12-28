"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckIcon } from "@/components/icons";
import { Modal } from "@/components/Modal";
import { useSession } from "@/components/session";
import { formatDate } from "@/lib/format";
import { fieldErrors } from "@/components/AuthForms";
import { districtsOf } from "@/components/use-locations";
import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { facebookHref, instagramHref, tiktokHref, websiteHref, whatsAppHref } from "@/lib/contact";
import type { Locations } from "@/lib/live-locations";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { useLocale } from "@/lib/i18n/use-locale";
import { t } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";

export interface ProfileUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  facebookUrl: string | null;
  instagramHandle: string | null;
  /** The seller's own site, canonical. Shown on the store page and beside the contact channels. */
  websiteUrl?: string | null;
  /** The seller's TikTok profile, canonical. */
  tiktokUrl?: string | null;
  accountType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN";
  districtId: number | null;
  createdAt: string;
  emailVerified?: boolean;
  /** False for a Google-only account: there is no password to confirm a closure with. */
  hasPassword?: boolean;
}

/**
 * My Profile: the account itself. My Listings (/dashboard) is a different page and holds the
 * books he has listed; this one never shows listings.
 */
export function ProfileForm({ user, locations }: { user: ProfileUser; locations: Locations }) {
  const locale = useLocale();
  const router = useRouter();
  const { refresh, signOut } = useSession();

  const currentDistrict = locations.districts.find((d) => d.id === user.districtId) ?? null;
  const currentGovernorate =
    locations.governorates.find((g) => g.id === currentDistrict?.governorateId)?.name ?? "";

  const [form, setForm] = useState({
    name: user.fullName,
    whatsapp: user.whatsappNumber ?? "",
    facebook: user.facebookUrl ?? "",
    instagram: user.instagramHandle ?? "",
    website: user.websiteUrl ?? "",
    tiktok: user.tiktokUrl ?? "",
    governorate: currentGovernorate,
    district: currentDistrict?.name ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);
  // Who this person has blocked, and the one action that matters here: lifting it.
  const [blocked, setBlocked] = useState<{ id: string; name: string }[]>([]);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ items: { id: string; name: string }[] }>("/api/users/me/blocks")
      .then((body) => {
        if (!cancelled) setBlocked(body?.items ?? []);
      })
      .catch(() => {
        // A list that cannot be read shows as empty rather than as an error on the profile.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function unblock(id: string) {
    try {
      await apiMutate(`/api/users/${id}/block`, "DELETE");
      setBlocked((current) => current.filter((person) => person.id !== id));
    } catch {
      // Leaving the row in place is honest: the unblock did not happen.
    }
  }

  const districts = districtsOf(locations, form.governorate);
  // Cairo, the same on the server and in the browser. A bare toLocaleDateString read the
  // visitor's own clock here, which disagreed with the server render and broke hydration.
  const memberSince = formatDate(user.createdAt, locale);

  async function resendVerification() {
    setVerificationError(null);
    try {
      await apiMutate("/api/auth/email/verify/request", "POST");
      setVerificationSent(true);
    } catch (cause) {
      setVerificationError(
        cause instanceof Error ? cause.message : t(locale, "prof.emailFailed"),
      );
    }
  }

  async function save() {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = t(locale, "prof.errName");
    // The same rule the link builder applies: if it cannot open a chat, it is not saved.
    if (form.whatsapp.trim() && !whatsAppHref(form.whatsapp))
      next.whatsapp = t(locale, "prof.errPhone");
    if (form.facebook.trim() && !facebookHref(form.facebook))
      next.facebook = t(locale, "prof.facebookHint");
    if (form.instagram.trim() && !instagramHref(form.instagram))
      next.instagram = t(locale, "prof.instagramHint");
    // The same rule as the links above: a value that cannot open a page is not saved.
    if (form.website.trim() && !websiteHref(form.website))
      next.website = t(locale, "prof.websiteHint");
    if (form.tiktok.trim() && !tiktokHref(form.tiktok))
      next.tiktok = t(locale, "prof.tiktokHint");

    const district = districts.find((d) => d.name === form.district);
    if (form.governorate && !district) next.district = t(locale, "prof.errDistrict");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setPending(true);
    try {
      await apiMutate("/api/users/me", "PATCH", {
        fullName: form.name.trim(),
        // An empty string clears the field on the API; null would mean "leave it as it was".
        whatsappNumber: form.whatsapp.trim(),
        facebookUrl: form.facebook.trim(),
        instagramHandle: form.instagram.trim(),
        websiteUrl: form.website.trim(),
        tiktokUrl: form.tiktok.trim(),
        districtId: district?.id ?? null,
      });
      await refresh();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (cause) {
      setErrors(fieldErrors(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
    <form
      method="post"
      className="mt-6 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      noValidate
    >
      <div className="border border-rule bg-white p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold text-brown">{t(locale, "prof.account")}</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">
          {t(locale, "prof.identityNote")}
        </p>

        {errors.form && (
          <p
            role="alert"
            className="mt-4 border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral"
          >
            {errors.form}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3 border-y border-rule py-3">
          <div className="min-w-0 flex-1">
            <p className="t-label text-muted">{t(locale, "prof.emailStatus")}</p>
            <p className="mt-1 text-[13px] text-brown">
              {user.emailVerified
                ? t(locale, "prof.emailConfirmed")
                : t(locale, "prof.emailUnconfirmed")}
            </p>
          </div>
          {!user.emailVerified && (
            <button
              type="button"
              disabled={verificationSent || pending}
              onClick={() => void resendVerification()}
              className={cx(pillBase, pillSize.md, pill.outline)}
            >
              {verificationSent ? t(locale, "prof.linkSent") : t(locale, "prof.sendLink")}
            </button>
          )}
        </div>
        {verificationError && (
          <p role="alert" className="mt-2 text-[12.5px] font-medium text-coral">
            {verificationError}
          </p>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-name" className={label}>{t(locale, "prof.name")}</label>
            <input
              id="profile-name"
              name="name"
              autoComplete="name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className={field}
            />
            {errors.name && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.name}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="profile-email" className={label}>{t(locale, "prof.email")}</label>
            <input
              id="profile-email"
              name="email"
              type="email"
              value={user.email ?? ""}
              readOnly
              className={cx(field, "bg-cream text-brown-2")}
            />
            <p className="mt-1.5 text-[11.5px] text-muted">{t(locale, "prof.emailFixed")}</p>
          </div>

          <div>
            <label htmlFor="profile-phone" className={label}>{t(locale, "prof.phone")}</label>
            <input
              id="profile-phone"
              name="phone"
              type="tel"
              value={user.phone ?? ""}
              readOnly
              className={cx(field, "bg-cream text-brown-2")}
            />
          </div>

          <div>
            <label htmlFor="profile-whatsapp" className={label}>{t(locale, "prof.whatsapp")}</label>
            <input
              id="profile-whatsapp"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              value={form.whatsapp}
              onChange={(event) => setForm({ ...form, whatsapp: event.target.value })}
              className={field}
              placeholder="+20 100 000 0000"
            />
            {errors.whatsapp && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.whatsapp}
              </p>
            )}
            {!errors.whatsapp && form.whatsapp.trim() && whatsAppHref(form.whatsapp) && (
              <p className="mt-1.5 text-[11.5px] text-muted">{t(locale, "prof.waNote")}</p>
            )}
          </div>

          <div>
            <label htmlFor="profile-governorate" className={label}>{t(locale, "prof.governorate")}</label>
            <select
              id="profile-governorate"
              name="governorate"
              value={form.governorate}
              onChange={(event) =>
                setForm({
                  ...form,
                  governorate: event.target.value,
                  district: districtsOf(locations, event.target.value)[0]?.name ?? "",
                })
              }
              className={field}
            >
              <option value="">{t(locale, "prof.choose")}</option>
              {locations.governorates.map((g) => (
                <option key={g.id} value={g.name}>
                  {locale === "ar" && g.nameAr ? g.nameAr : g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="profile-district" className={label}>{t(locale, "prof.district")}</label>
            <select
              id="profile-district"
              name="district"
              value={form.district}
              disabled={!form.governorate}
              onChange={(event) => setForm({ ...form, district: event.target.value })}
              className={cx(field, "disabled:opacity-50")}
            >
              <option value="">{t(locale, "prof.choose")}</option>
              {districts.map((d) => (
                <option key={d.id} value={d.name}>
                  {locale === "ar" && d.nameAr ? d.nameAr : d.name}
                </option>
              ))}
            </select>
            {errors.district && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.district}
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="profile-facebook" className={label}>{t(locale, "prof.facebook")}</label>
            <input
              id="profile-facebook"
              name="facebook"
              value={form.facebook}
              onChange={(event) => setForm({ ...form, facebook: event.target.value })}
              className={field}
              placeholder={t(locale, "prof.facebookExample")}
            />
            {errors.facebook && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.facebook}
              </p>
            )}
            {!errors.facebook && form.facebook.trim() && facebookHref(form.facebook) && (
              <p className="mt-1.5 text-[11.5px] text-muted">
                {t(locale, "prof.savedAs")} {facebookHref(form.facebook)}.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="profile-instagram" className={label}>{t(locale, "prof.instagram")}</label>
            <input
              id="profile-instagram"
              name="instagram"
              value={form.instagram}
              onChange={(event) => setForm({ ...form, instagram: event.target.value })}
              className={field}
              placeholder={t(locale, "prof.instagramExample")}
            />
            {errors.instagram && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.instagram}
              </p>
            )}
            {!errors.instagram && form.instagram.trim() && instagramHref(form.instagram) && (
              <p className="mt-1.5 text-[11.5px] text-muted">
                {t(locale, "prof.savedAs")} {instagramHref(form.instagram)}.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="profile-website" className={label}>{t(locale, "prof.website")}</label>
            <input
              id="profile-website"
              name="website"
              inputMode="url"
              dir="ltr"
              value={form.website}
              onChange={(event) => setForm({ ...form, website: event.target.value })}
              className={field}
              placeholder={t(locale, "prof.websiteExample")}
            />
            {errors.website && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.website}
              </p>
            )}
            {!errors.website && form.website.trim() && websiteHref(form.website) && (
              <p className="mt-1.5 break-all text-[11.5px] text-muted">
                {t(locale, "prof.savedAs")} {websiteHref(form.website)}.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="profile-tiktok" className={label}>{t(locale, "prof.tiktok")}</label>
            <input
              id="profile-tiktok"
              name="tiktok"
              dir="ltr"
              value={form.tiktok}
              onChange={(event) => setForm({ ...form, tiktok: event.target.value })}
              className={field}
              placeholder={t(locale, "prof.tiktokExample")}
            />
            {errors.tiktok && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.tiktok}
              </p>
            )}
            {!errors.tiktok && form.tiktok.trim() && tiktokHref(form.tiktok) && (
              <p className="mt-1.5 break-all text-[11.5px] text-muted">
                {t(locale, "prof.savedAs")} {tiktokHref(form.tiktok)}.
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={cx(pillBase, pillSize.md, pill.lavender)}>
            {pending ? t(locale, "prof.saving") : t(locale, "prof.save")}
          </button>
          <Link href={hrefFor(locale, "/dashboard")} className={cx(pillBase, pillSize.md, pill.oatmeal)}>{t(locale, "prof.goListings")}</Link>
          <span
            aria-live="polite"
            className={cx(
              "flex items-center gap-1.5 text-[12.5px] font-medium text-sage-ink transition-opacity duration-[140ms]",
              saved ? "opacity-100" : "opacity-0",
            )}
          >
            <CheckIcon size={14} />{t(locale, "prof.saved")}</span>
        </div>
      </div>

      <div className="border border-rule bg-white p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold text-brown">{t(locale, "prof.blocked")}</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">
          {t(locale, "prof.blockedNote")}
        </p>
        {blocked.length === 0 ? (
          <p className="mt-3 text-[13px] text-muted">{t(locale, "prof.noneBlocked")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {blocked.map((person) => (
              <li key={person.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-brown">
                  {person.name}
                </span>
                <button
                  type="button"
                  onClick={() => void unblock(person.id)}
                  className={cx(pillBase, pillSize.md, pill.outline)}
                >{t(locale, "prof.unblock")}</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border border-rule bg-white p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold text-brown">{t(locale, "prof.accountDetails")}</h2>
        <dl className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="text-[10px] tracking-[0.2em] uppercase text-muted">{t(locale, "prof.accountType")}</dt>
            <dd className="mt-1 text-brown">
              {user.accountType === "BOOKSTORE" ? t(locale, "prof.bookstore") : t(locale, "prof.individual")}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] tracking-[0.2em] uppercase text-muted">{t(locale, "prof.memberSince")}</dt>
            <dd className="mt-1 text-brown tabular-nums">{memberSince}</dd>
          </div>
        </dl>
      </div>
    </form>

    <AccountDataCard
      email={user.email ?? ""}
      hasPassword={user.hasPassword !== false}
      onClosed={async () => {
        await signOut();
        router.push(hrefFor(locale, "/"));
      }}
    />
    </>
  );
}

/**
 * The account holder's own two rights, on their own page: a copy of what the site holds about
 * them, and the way to close the account without writing to an administrator and waiting.
 *
 * It sits outside the profile form: both of these are not a field, and a delete button inside a
 * form that saves a profile is a button that submits the wrong thing.
 */
function AccountDataCard({
  email,
  hasPassword,
  onClosed,
}: {
  email: string;
  hasPassword: boolean;
  onClosed: () => Promise<void>;
}) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function close() {
    setPending(true);
    setFailure(null);
    setErrors({});
    try {
      await apiMutate("/api/users/me", "DELETE", {
        email: confirmEmail.trim(),
        password: hasPassword ? password : undefined,
      });
      await onClosed();
    } catch (cause) {
      if (cause instanceof ApiError) {
        setErrors(
          Object.fromEntries(
            Object.entries(cause.fieldErrors).map(([field, messages]) => [field, messages[0]]),
          ),
        );
        if (Object.keys(cause.fieldErrors).length === 0) setFailure(cause.message);
      } else {
        setFailure(t(locale, "prof.closeFailed"));
      }
      setPending(false);
    }
  }

  return (
    <div className="mt-4 border border-rule bg-white p-5 sm:p-6">
      <h2 className="font-display text-[20px] font-semibold text-brown">{t(locale, "prof.yourData")}</h2>
      <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-taupe">
        {t(locale, "prof.dataNote")}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          href="/api/users/me/export"
          download
          className={cx(pillBase, pillSize.md, pill.outline)}
        >{t(locale, "prof.download")}</a>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cx(pillBase, pillSize.md, "text-coral hover:bg-coral/10")}
        >{t(locale, "prof.delete")}</button>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
        {t(locale, "prof.dataFormat")}
      </p>

      <Modal
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title={t(locale, "prof.closeTitle")}
        description={t(locale, "prof.closeNote")}
        size="sm"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setOpen(false)}
              className={cx(pillBase, pillSize.md, pill.oatmeal, "flex-1 disabled:opacity-60")}
            >{t(locale, "prof.keep")}</button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void close()}
              className={cx(pillBase, pillSize.md, pill.coral, "flex-1 disabled:opacity-60")}
            >
              {pending ? t(locale, "prof.closing") : t(locale, "prof.closeConfirm")}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="close-email" className={label}>
              {t(locale, "prof.closeConfirmLine").replace("{email}", email)}
            </label>
            <input
              id="close-email"
              value={confirmEmail}
              onChange={(event) => setConfirmEmail(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              className={field}
            />
            {errors.email && (
              <p role="alert" className="mt-1 text-[12px] font-medium text-coral">
                {errors.email}
              </p>
            )}
          </div>
          {hasPassword && (
            <div>
              <label htmlFor="close-password" className={label}>{t(locale, "prof.password")}</label>
              <input
                id="close-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                className={field}
              />
              {errors.password && (
                <p role="alert" className="mt-1 text-[12px] font-medium text-coral">
                  {errors.password}
                </p>
              )}
            </div>
          )}
          {failure && (
            <p role="alert" className="border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] text-coral">
              {failure}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
