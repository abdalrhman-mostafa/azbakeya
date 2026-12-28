"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session";
import { districtsOf } from "@/components/use-locations";
import { fieldErrors } from "@/components/AuthForms";
import { apiMutate } from "@/lib/api";
import { checkPhone } from "@/lib/phone";
import type { Locations } from "@/lib/live-locations";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { SpinnerIcon } from "@/components/icons";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { clearedSignupTypeCookie } from "@/lib/signup-type";
import { hrefFor } from "@/lib/i18n/locales";

/**
 * The registration details a Google sign-in never asks for, in one form: phone, governorate and
 * district, how the account sells, and the terms.
 *
 * The rules are the email form's rules, and the API decides: the same phone normalisation, the same
 * district lookup, the same "store name is required for a bookstore", the same terms checkbox. What
 * differs is only that the account already exists, so the button finishes it rather than creating it.
 */
/** The type the register form left for this step has been used: it does not outlive the step. */
function clearSignupType() {
  try {
    document.cookie = clearedSignupTypeCookie();
  } catch {
    // A browser that refuses cookies still finishes the account; the cookie simply expires.
  }
}

export function CompleteRegistration({
  locations,
  accountType,
  returnTo,
}: {
  locations: Locations;
  accountType: string;
  returnTo: string;
}) {
  const router = useRouter();
  const { refresh } = useSession();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);

  const [sellerType, setSellerType] = useState<"Individual" | "Bookstore">(
    accountType === "BOOKSTORE" ? "Bookstore" : "Individual",
  );
  // An administrator sells as an individual and cannot become a bookstore here: the role is not
  // something a form hands out.
  const canChooseType = accountType !== "ADMIN";

  const [form, setForm] = useState({
    phone: "",
    governorate: "",
    district: "",
    storeName: "",
    terms: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const districts = districtsOf(locations, form.governorate);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const phone = checkPhone(form.phone, locale);
    const district = districts.find((item) => item.name === form.district);

    // What he asked for on a shop: a name, the shop's name, a phone and an email finish it, and
    // the place is optional because a shop can be online only. An individual still says where they
    // sell from, exactly as the email form always asked.
    const next: Record<string, string> = {};
    if (phone.problem) next.phone = phone.problem;
    if (sellerType === "Individual") {
      if (!form.governorate) next.governorate = tr("reg.errGovernorate");
      if (!form.district || !district) next.district = tr("reg.errDistrict");
    }
    if (sellerType === "Bookstore" && !form.storeName.trim())
      next.storeName = "Enter your store name.";
    if (!form.terms) next.terms = tr("reg.terms");

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setPending(true);
    try {
      await apiMutate("/api/users/me/onboarding", "POST", {
        phone: phone.value,
        districtId: district?.id,
        accountType: sellerType === "Bookstore" ? "BOOKSTORE" : "INDIVIDUAL",
        storeName: sellerType === "Bookstore" ? form.storeName.trim() : undefined,
        acceptedTerms: form.terms,
      });
      clearSignupType();
      await refresh();
      router.push(returnTo);
      router.refresh();
    } catch (cause) {
      setErrors(fieldErrors(cause));
      setPending(false);
    }
  }

  async function skip() {
    setSkipping(true);
    try {
      await apiMutate("/api/users/me/onboarding/skip", "POST");
    } catch {
      // Answering "later" is not worth a failed screen: the account is signed in either way, and
      // the step will simply be offered again next time.
    }
    clearSignupType();
    router.push(returnTo);
    router.refresh();
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      {canChooseType && (
        <fieldset>
          <legend className={label}>{tr("reg.accountType")}</legend>
          <div className="flex gap-2">
            {(["Individual", "Bookstore"] as const).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={sellerType === type}
                onClick={() => setSellerType(type)}
                className={cx(
                  "h-11 flex-1 rounded-none text-[13.5px] font-semibold transition-colors duration-[140ms] ease-out",
                  sellerType === type ? "bg-lavender text-white" : "bg-oatmeal text-charcoal hover:bg-sand",
                )}
              >
                {tr(type === "Individual" ? "reg.individual" : "reg.bookstore")}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {errors.form && (
        <p role="alert" className="border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral">
          {errors.form}
        </p>
      )}

      <Field id="complete-phone" label={tr("reg.phone")} error={errors.phone}>
        <input
          id="complete-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={(event) => setForm({ ...form, phone: event.target.value })}
          className={field}
          placeholder="+20 100 000 0000"
        />
      </Field>
      <p className="-mt-2 text-[11.5px] text-muted">
        {tr("reg.phoneHint")}.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Field
          id="complete-governorate"
          label={
            sellerType === "Bookstore"
              ? `${tr("reg.governorate")} ${tr("sell.optional")}`
              : tr("reg.governorate")
          }
          error={errors.governorate}
        >
          <select
            id="complete-governorate"
            name="governorate"
            value={form.governorate}
            onChange={(event) =>
              setForm({ ...form, governorate: event.target.value, district: "" })
            }
            className={field}
          >
            <option value="">{tr("reg.choose")}</option>
            {locations.governorates.map((g) => (
              <option key={g.id} value={g.name}>
                {locale === "ar" && g.nameAr ? g.nameAr : g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="complete-district"
          label={
            sellerType === "Bookstore" ? `${tr("reg.district")} ${tr("sell.optional")}` : tr("reg.district")
          }
          error={errors.district}
        >
          <select
            id="complete-district"
            name="district"
            value={form.district}
            disabled={!form.governorate}
            onChange={(event) => setForm({ ...form, district: event.target.value })}
            className={cx(field, "disabled:opacity-50")}
          >
            <option value="">{tr("reg.choose")}</option>
            {districts.map((d) => (
              <option key={d.id} value={d.name}>
                {locale === "ar" && d.nameAr ? d.nameAr : d.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {sellerType === "Bookstore" && (
        <Field id="complete-store" label={tr("reg.storeName")} error={errors.storeName}>
          <input
            id="complete-store"
            name="storeName"
            autoComplete="organization"
            value={form.storeName}
            onChange={(event) => setForm({ ...form, storeName: event.target.value })}
            className={field}
            placeholder={tr("reg.storeNameExample")}
          />
        </Field>
      )}

      <div>
        <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-relaxed text-taupe">
          <input
            type="checkbox"
            name="terms"
            checked={form.terms}
            onChange={(event) => setForm({ ...form, terms: event.target.checked })}
            className="mt-0.5 size-4 shrink-0 accent-[#8879b0]"
          />
          <span>
            {locale === "ar" ? (
              <>
                اقبل{" "}
                <Link href={hrefFor(locale, "/about#terms")} className="font-semibold text-charcoal hover:underline">
                  الشروط
                </Link>{" "}
                و
                <Link href={hrefFor(locale, "/about#privacy")} className="font-semibold text-charcoal hover:underline">
                  سياسة الخصوصية
                </Link>{" "}
                للمتابعة.
              </>
            ) : (
              <>
                I agree to the{" "}
                <Link href={hrefFor(locale, "/about#terms")} className="font-semibold text-charcoal hover:underline">
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link href={hrefFor(locale, "/about#privacy")} className="font-semibold text-charcoal hover:underline">
                  Privacy Policy
                </Link>
                . Listings are free and Azbakeya takes no commission.
              </>
            )}
          </span>
        </label>
        {errors.terms && (
          <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
            {errors.terms}
          </p>
        )}
      </div>

      <button type="submit" disabled={pending || skipping} className={cx(pillBase, pillSize.lg, pill.lavender, "w-full")}>
        {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
        {pending ? tr("auth.saving") : tr("reg.finish")}
      </button>

      <p className="pt-1 text-center text-[12.5px] text-taupe">
        <button
          type="button"
          onClick={() => void skip()}
          disabled={pending || skipping}
          className="font-semibold text-charcoal underline"
        >
          {skipping ? tr("reg.takingYouIn") : tr("reg.later")}
        </button>{" "}
        {tr("reg.laterNote")}
      </p>
    </form>
  );
}

function Field({
  id,
  label: text,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      {children}
      {error && (
        <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
          {error}
        </p>
      )}
    </div>
  );
}
