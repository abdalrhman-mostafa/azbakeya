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
import { facebookHref, whatsAppHref } from "@/lib/contact";
import type { Locations } from "@/lib/live-locations";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { useLocale } from "@/lib/i18n/use-locale";

export interface ProfileUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  whatsappNumber: string | null;
  facebookUrl: string | null;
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
  const memberSince = formatDate(user.createdAt);

  async function resendVerification() {
    setVerificationError(null);
    try {
      await apiMutate("/api/auth/email/verify/request", "POST");
      setVerificationSent(true);
    } catch (cause) {
      setVerificationError(
        cause instanceof Error ? cause.message : "The email could not be sent.",
      );
    }
  }

  async function save() {
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = "Enter your full name.";
    // The same rule the link builder applies: if it cannot open a chat, it is not saved.
    if (form.whatsapp.trim() && !whatsAppHref(form.whatsapp))
      next.whatsapp = "Enter a number that works internationally, for example +20 100 123 4567.";
    if (form.facebook.trim() && !facebookHref(form.facebook))
      next.facebook = "Paste your profile link (facebook.com/your.name) or just your username.";

    const district = districts.find((d) => d.name === form.district);
    if (form.governorate && !district) next.district = "Choose a district from the list.";

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setPending(true);
    try {
      await apiMutate("/api/users/me", "PATCH", {
        fullName: form.name.trim(),
        // An empty string clears the field on the API; null would mean "leave it as it was".
        whatsappNumber: form.whatsapp.trim(),
        facebookUrl: form.facebook.trim(),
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
        <h2 className="font-display text-[20px] font-semibold text-brown">Account</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">
          This is who you are on Azbakeya. Buyers see your name and WhatsApp number on every
          listing you publish.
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
            <p className="t-label text-muted">Email status</p>
            <p className="mt-1 text-[13px] text-brown">
              {user.emailVerified
                ? "Confirmed. Buyers and sellers can trust this address."
                : "Not confirmed yet. Confirm it so a password reset can reach you."}
            </p>
          </div>
          {!user.emailVerified && (
            <button
              type="button"
              disabled={verificationSent || pending}
              onClick={() => void resendVerification()}
              className={cx(pillBase, pillSize.md, pill.outline)}
            >
              {verificationSent ? "Link sent" : "Send the link"}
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
            <label htmlFor="profile-name" className={label}>
              Full name
            </label>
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
            <label htmlFor="profile-email" className={label}>
              Email
            </label>
            <input
              id="profile-email"
              name="email"
              type="email"
              value={user.email ?? ""}
              readOnly
              className={cx(field, "bg-cream text-brown-2")}
            />
            <p className="mt-1.5 text-[11.5px] text-muted">
              The address you signed up with. It cannot be changed here.
            </p>
          </div>

          <div>
            <label htmlFor="profile-phone" className={label}>
              Phone (account)
            </label>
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
            <label htmlFor="profile-whatsapp" className={label}>
              WhatsApp for buyers
            </label>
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
              <p className="mt-1.5 text-[11.5px] text-muted">
                Buyers open wa.me with this number.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="profile-governorate" className={label}>
              Governorate
            </label>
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
              <option value="">Choose</option>
              {locations.governorates.map((g) => (
                <option key={g.id} value={g.name}>
                  {locale === "ar" && g.nameAr ? g.nameAr : g.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="profile-district" className={label}>
              District
            </label>
            <select
              id="profile-district"
              name="district"
              value={form.district}
              disabled={!form.governorate}
              onChange={(event) => setForm({ ...form, district: event.target.value })}
              className={cx(field, "disabled:opacity-50")}
            >
              <option value="">Choose</option>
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
            <label htmlFor="profile-facebook" className={label}>
              Facebook profile (optional)
            </label>
            <input
              id="profile-facebook"
              name="facebook"
              value={form.facebook}
              onChange={(event) => setForm({ ...form, facebook: event.target.value })}
              className={field}
              placeholder="facebook.com/your.profile"
            />
            {errors.facebook && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.facebook}
              </p>
            )}
            {!errors.facebook && form.facebook.trim() && facebookHref(form.facebook) && (
              <p className="mt-1.5 text-[11.5px] text-muted">
                Saved as {facebookHref(form.facebook)}.
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className={cx(pillBase, pillSize.md, pill.lavender)}>
            {pending ? "Saving…" : "Save changes"}
          </button>
          <Link href="/dashboard" className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            Go to My Listings
          </Link>
          <span
            aria-live="polite"
            className={cx(
              "flex items-center gap-1.5 text-[12.5px] font-medium text-sage-ink transition-opacity duration-[140ms]",
              saved ? "opacity-100" : "opacity-0",
            )}
          >
            <CheckIcon size={14} />
            Profile saved
          </span>
        </div>
      </div>

      <div className="border border-rule bg-white p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold text-brown">Blocked people</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">
          A blocked person cannot message you and cannot start a new conversation with you. The
          threads you already have stay readable, and you can lift a block whenever you want.
        </p>
        {blocked.length === 0 ? (
          <p className="mt-3 text-[13px] text-muted">Nobody is blocked.</p>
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
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border border-rule bg-white p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold text-brown">Account details</h2>
        <dl className="mt-3 grid gap-3 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="text-[10px] tracking-[0.2em] uppercase text-muted">Account type</dt>
            <dd className="mt-1 text-brown">
              {user.accountType === "BOOKSTORE" ? "Bookstore" : "Individual seller"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] tracking-[0.2em] uppercase text-muted">Member since</dt>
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
        router.push("/");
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
        setFailure("The account was not closed. Try again.");
      }
      setPending(false);
    }
  }

  return (
    <div className="mt-4 border border-rule bg-white p-5 sm:p-6">
      <h2 className="font-display text-[20px] font-semibold text-brown">Your data</h2>
      <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-taupe">
        A copy of everything this account has on Azbakeya, yours to keep, and the way out if you
        want the account closed. Neither one needs an administrator.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a
          href="/api/users/me/export"
          download
          className={cx(pillBase, pillSize.md, pill.outline)}
        >
          Download my data
        </a>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cx(pillBase, pillSize.md, "text-coral hover:bg-coral/10")}
        >
          Delete my account
        </button>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
        The download is a JSON file: your profile, your listings, your messages, your exchanges and
        your notifications.
      </p>

      <Modal
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title="Close this account?"
        description="Your listings come off the shop, your contact details are cleared and you are signed out everywhere. This cannot be undone from here."
        size="sm"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setOpen(false)}
              className={cx(pillBase, pillSize.md, pill.oatmeal, "flex-1 disabled:opacity-60")}
            >
              Keep my account
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void close()}
              className={cx(pillBase, pillSize.md, pill.coral, "flex-1 disabled:opacity-60")}
            >
              {pending ? "Closing…" : "Close account"}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <div>
            <label htmlFor="close-email" className={label}>
              Type {email} to confirm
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
              <label htmlFor="close-password" className={label}>
                Your password
              </label>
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
