"use client";

import { apiMutate, ApiError } from "@/lib/api";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useShake } from "@/lib/motion";
import { CheckIcon, SpinnerIcon } from "@/components/icons";
import { GoogleMark } from "@/components/brand-icons";
import { useSession, type ApiUser } from "@/components/session";
import { useLocale } from "@/lib/i18n/use-locale";
import { normaliseSignupType, signupTypeCookie } from "@/lib/signup-type";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { hrefFor } from "@/lib/i18n/locales";
import { districtsOf, useLocations } from "@/components/use-locations";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { checkPhone } from "@/lib/phone";
import { emailProblem, nameProblem } from "@/lib/validate";

/** The API's own rule: 8 characters with at least one letter and one digit. */
export function passwordProblem(value: string, tr: (id: StringId) => string = (id) => t("en", id)): string | null {
  if (value.length < 8) return tr("reg.errShort");
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value))
    return tr("reg.errWeak");
  return null;
}

const API_FIELD: Record<string, string> = {
  fullName: "name",
  storeName: "storeName",
  email: "email",
  password: "password",
  phone: "phone",
  acceptedTerms: "terms",
  accountType: "form",
  districtId: "district",
  governorateId: "governorate",
  whatsappNumber: "whatsapp",
  facebookUrl: "facebook",
};

/** Every API field error lands on the field it belongs to, never on a different one. */
export function fieldErrors(
  cause: unknown,
  tr: (id: StringId) => string = (id) => t("en", id),
): Record<string, string> {
  if (!(cause instanceof ApiError)) {
    return { form: cause instanceof Error ? cause.message : tr("reg.errGeneric") };
  }

  const next: Record<string, string> = {};
  for (const [key, messages] of Object.entries(cause.fieldErrors)) {
    const target = API_FIELD[key] ?? key;
    if (messages[0]) next[target] = messages[0];
  }
  if (Object.keys(next).length === 0) next.form = cause.message;
  return next;
}

/**
 * Where to go once a person is signed in. A page can send them here with ?next=, which is how a
 * reader who was on an Arabic page stays in Arabic, and only a path on this site is accepted: a
 * value that could point somewhere else is dropped rather than followed.
 */
function useReturnPath(fallback: string): string {
  const params = useSearchParams();
  const next = params.get("next") ?? "";
  return next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

export function LoginForm() {
  const router = useRouter();
  const returnTo = useReturnPath("/dashboard");
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.includes("@")) {
      setError(tr("auth.emailYouSignedUpWith"));
      return;
    }
    if (!password) {
      setError(tr("reg.errNoPassword"));
      return;
    }
    setError(null);
    setPending(true);
    signIn(email, password)
      .then(() => router.push(returnTo))
      .catch((cause: unknown) => {
        // A wrong password is the error an Arabic reader meets most often, and the API answers
        // it in English: say it in the reader's language instead.
        setError(
          cause instanceof ApiError && cause.status === 401 && locale === "ar"
            ? tr("auth.badCredentials")
            : cause instanceof Error
              ? cause.message
              : tr("reg.errSignIn"),
        );
        setPending(false);
      });
  }

  return (
    <form method="post" onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="login-email" className={label}>
          {tr("auth.email")}
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className={field}
        />
      </div>

      <div>
        <label htmlFor="login-password" className={label}>
          {tr("auth.password")}
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={tr("auth.passwordPlaceholder")}
          className={field}
        />
      </div>

      <div className="flex items-center justify-between">
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] text-charcoal">
          <input
            type="checkbox"
            name="remember"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="size-4 accent-[#8879b0]"
          />
          {tr("auth.remember")}
        </label>
        <Link
          href={hrefFor(locale, "/forgot-password")}
          className="text-[13px] font-semibold text-coral hover:underline"
        >
          {tr("auth.forgot")}
        </Link>
      </div>

      {error && (
        <p role="alert" className="text-[13px] font-medium text-coral">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className={cx(pillBase, pillSize.lg, pill.lavender, "w-full")}
      >
        {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
        {pending ? tr("auth.signingIn") : tr("auth.signIn")}
      </button>

      <GoogleButton returnTo={returnTo} />

      <p className="pt-1 text-center text-[13px] text-taupe">
        {tr("auth.newHere")}{" "}
        <Link href={hrefFor(locale, "/register")} className="font-semibold text-charcoal hover:underline">
          {tr("auth.createAccount")}
        </Link>
      </p>
    </form>
  );
}

export function RegisterForm({ initialType }: { initialType?: string }) {
  const router = useRouter();
  const returnTo = useReturnPath("/dashboard");
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const { adoptUser } = useSession();
  const { locations, ready } = useLocations();
  const [sellerType, setSellerType] = useState<"Individual" | "Bookstore">(
    initialType === "bookstore" ? "Bookstore" : "Individual",
  );
  const [form, setForm] = useState({
    name: "",
    storeName: "",
    storeDescription: "",
    branchGovernorate: "",
    branchDistrict: "",
    branchStreet: "",
    email: "",
    password: "",
    governorate: "",
    district: "",
    phone: "",
    terms: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [sentTo, setSentTo] = useState("");
  // one shake per refused submit, on the form itself
  const { ref: formRef, shake } = useShake<HTMLFormElement>();

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  const districts = districtsOf(locations, form.governorate);
  const branchDistricts = districtsOf(locations, form.branchGovernorate);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Every field is trimmed before it is judged or sent, and the phone is put into the E.164 shape
    // the API stores. The same rules run again on the server, which is what actually decides.
    const name = form.name.trim();
    const email = form.email.trim();
    const storeName = form.storeName.trim();
    const phone = checkPhone(form.phone, locale);

    const next: Record<string, string> = {};
    const nameIssue = nameProblem(name, locale);
    if (nameIssue) next.name = nameIssue;
    const emailIssue = emailProblem(email, locale);
    if (emailIssue) next.email = emailIssue;
    const weak = passwordProblem(form.password, tr);
    if (weak) next.password = weak;
    // A bookstore answers the address once: the main branch's. Asking for the same governorate and
    // district a second time, further down the same form, is the duplicate this used to be.
    if (sellerType === "Bookstore") {
      if (!form.branchGovernorate) next.branchGovernorate = tr("reg.errStoreGovernorate");
      if (!form.branchDistrict) next.branchDistrict = tr("reg.errStoreDistrict");
      if (!form.branchStreet.trim()) next.branchStreet = tr("reg.errStoreStreet");
    } else {
      if (!form.governorate) next.governorate = tr("reg.errGovernorate");
      if (!form.district) next.district = tr("reg.errDistrict");
    }
    if (phone.problem) next.phone = phone.problem;
    if (sellerType === "Bookstore" && !storeName) next.storeName = tr("reg.errStoreName");
    if (!form.terms) next.terms = tr("reg.terms");

    setErrors(next);
    if (Object.keys(next).length > 0) {
      shake();
      return;
    }

    const addressGovernorate =
      sellerType === "Bookstore" ? form.branchGovernorate : form.governorate;
    const addressDistrict = sellerType === "Bookstore" ? form.branchDistrict : form.district;
    const district = districtsOf(locations, addressGovernorate).find(
      (item) => item.name === addressDistrict,
    );
    const e164 = phone.value!;

    setPending(true);
    apiMutate<{ user: ApiUser }>("/api/auth/register", "POST", {
      fullName: name,
      email,
      phone: e164,
      password: form.password,
      accountType: sellerType === "Bookstore" ? "BOOKSTORE" : "INDIVIDUAL",
      storeName: sellerType === "Bookstore" ? storeName : undefined,
      acceptedTerms: form.terms,
      // The account's language starts as the language of the page it was created on, so its email
      // arrives in the language the person was reading when they signed up.
      language: locale,
    })
      .then(async (body) => {
        // The API already set the session cookie, so the header can show the account right away.
        adoptUser(body.user);
        if (district) {
          // Registration has no district field of its own; the district answered above is kept on
          // the profile, so the account sells from where the person said they are.
          try {
            await apiMutate("/api/users/me", "PATCH", {
              fullName: name,
              whatsappNumber: e164,
              districtId: district.id,
            });
          } catch {
            // A profile that failed to save is not a failed account; he can set it on /profile.
          }
        }
        if (sellerType === "Bookstore" && form.branchStreet.trim()) {
          // The store's address was asked for on this form, so it is created here rather than
          // dropped: the branch is what buyers read on the store page.
          try {
            // No label: a label we write here is our word stored in the seller's row, which no page
            // can then translate. Without one, the page shows its own default in the reader's
            // language, and the seller can name the branch on the store page if they want to.
            await apiMutate("/api/bookstores/me/branches", "POST", {
              label: null,
              streetAddress: form.branchStreet.trim(),
              districtId: district?.id ?? null,
            });
          } catch {
            // Not a failed account either: the branch can be added on the store page.
          }
        }
        setSentTo(email);
        setDone(true);
        setPending(false);
        window.setTimeout(() => router.push(returnTo), 800);
      })
      .catch((cause: unknown) => {
        setErrors(fieldErrors(cause, tr));
        setPending(false);
        shake();
      });
  }

  if (done) {
    return (
      <div className="py-6 text-center">
        <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-sage/15 text-sage-ink">
          <span className="success-check" data-state="in">
            <CheckIcon size={22} />
          </span>
        </span>
        <p className="mt-3 text-[15px] font-semibold text-charcoal">
          Account created
        </p>
        <p className="mt-1.5 text-[13px] text-taupe">
          We sent a confirmation link to {sentTo}. Taking you to your dashboard…
        </p>
      </div>
    );
  }

  return (
    <form ref={formRef} method="post" onSubmit={submit} className="space-y-4" noValidate>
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
                sellerType === type
                  ? "bg-lavender text-white"
                  : "bg-oatmeal text-charcoal hover:bg-sand",
              )}
            >
              {tr(type === "Individual" ? "reg.individual" : "reg.bookstore")}
            </button>
          ))}
        </div>
      </fieldset>

      {errors.form && (
        <p
          role="alert"
          className="border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral"
        >
          {errors.form}
        </p>
      )}

      <Field id="register-name" label={tr("reg.fullName")} error={errors.name}>
        <input
          id="register-name"
          name="name"
          autoComplete="name"
          value={form.name}
          onChange={(event) => set("name", event.target.value)}
          className={field}
          placeholder={tr("reg.fullNameExample")}
        />
      </Field>

      {sellerType === "Bookstore" && (
        <>
          <Field id="register-store" label={tr("reg.storeName")} error={errors.storeName}>
            <input
              id="register-store"
              name="storeName"
              autoComplete="organization"
              value={form.storeName}
              onChange={(event) => set("storeName", event.target.value)}
              className={field}
              placeholder={tr("reg.storeNameExample")}
            />
          </Field>
          <Field id="register-store-description" label={tr("reg.storeDescription")}>
            <textarea
              id="register-store-description"
              name="storeDescription"
              rows={2}
              value={form.storeDescription}
              onChange={(event) => set("storeDescription", event.target.value)}
              className={field}
              placeholder={tr("reg.storeDescriptionExample")}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              id="register-branch-governorate"
              label={tr("reg.branchGovernorate")}
              error={errors.branchGovernorate}
            >
              <select
                id="register-branch-governorate"
                name="branchGovernorate"
                value={form.branchGovernorate}
                onChange={(event) => {
                  set("branchGovernorate", event.target.value);
                  set("branchDistrict", "");
                }}
                className={field}
              >
                <option value="">{ready ? tr("reg.choose") : tr("reg.loading")}</option>
                {locations.governorates.map((g) => (
                  <option key={g.id} value={g.name}>
                    {locale === "ar" && g.nameAr ? g.nameAr : g.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="register-branch-district" label={tr("reg.storeDistrict")} error={errors.branchDistrict}>
              <select
                id="register-branch-district"
                name="branchDistrict"
                value={form.branchDistrict}
                disabled={!form.branchGovernorate}
                onChange={(event) => set("branchDistrict", event.target.value)}
                className={cx(field, "disabled:opacity-50")}
              >
                <option value="">{tr("reg.choose")}</option>
                {branchDistricts.map((d) => (
                  <option key={d.id} value={d.name}>
                    {locale === "ar" && d.nameAr ? d.nameAr : d.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field id="register-branch-street" label={tr("reg.storeStreet")} error={errors.branchStreet}>
            <input
              id="register-branch-street"
              name="branchStreet"
              autoComplete="street-address"
              value={form.branchStreet}
              onChange={(event) => set("branchStreet", event.target.value)}
              className={field}
              placeholder="26 July Street"
            />
          </Field>
        </>
      )}

      <Field id="register-email" label={tr("auth.email")} error={errors.email}>
        <input
          id="register-email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          value={form.email}
          onChange={(event) => set("email", event.target.value)}
          className={field}
          placeholder="you@example.com"
        />
      </Field>

      <Field id="register-password" label={tr("reg.password")} error={errors.password}>
        <input
          id="register-password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(event) => set("password", event.target.value)}
          className={field}
          placeholder={tr("reg.passwordHint")}
        />
      </Field>

      {sellerType === "Individual" && (
      <div className="grid grid-cols-2 gap-3">
        <Field
          id="register-governorate"
          label={tr("reg.governorate")}
          error={errors.governorate}
        >
          <select
            id="register-governorate"
            name="governorate"
            value={form.governorate}
            onChange={(event) => {
              set("governorate", event.target.value);
              set("district", "");
            }}
            className={field}
          >
            <option value="">{ready ? tr("reg.choose") : tr("reg.loading")}</option>
            {locations.governorates.map((g) => (
              <option key={g.id} value={g.name}>
                {locale === "ar" && g.nameAr ? g.nameAr : g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="register-district" label={tr("reg.district")} error={errors.district}>
          <select
            id="register-district"
            name="district"
            value={form.district}
            disabled={!form.governorate}
            onChange={(event) => set("district", event.target.value)}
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
      )}

      <Field id="register-phone" label={tr("reg.phone")} error={errors.phone}>
        <input
          id="register-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={form.phone}
          onChange={(event) => set("phone", event.target.value)}
          className={field}
          placeholder="+20 100 000 0000"
        />
      </Field>

      <div>
        <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-relaxed text-taupe">
          <input
            type="checkbox"
            name="terms"
            checked={form.terms}
            onChange={(event) => set("terms", event.target.checked)}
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

      <button
        type="submit"
        disabled={pending}
        className={cx(pillBase, pillSize.lg, pill.lavender, "w-full")}
      >
        {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
        {pending ? tr("reg.submitting") : tr("reg.submit")}
      </button>

      <GoogleButton returnTo={returnTo} accountType={sellerType} />
    </form>
  );
}

/**
 * One navigation to the API, which answers with a redirect to Google. The route lives behind the
 * site's own origin so the session cookie lands on the origin the browser is using.
 */
function GoogleButton({ returnTo, accountType }: { returnTo: string; accountType?: string }) {
  const locale = useLocale();
  return (
    <a
      href={`/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`}
      // The type chosen above rides in a cookie: Google comes back on another page, and that page
      // otherwise asks the same question again - and a shop that answered "bookshop" landed as an
      // individual with no name to give it an address.
      onClick={() => {
        const chosen = normaliseSignupType(accountType);
        if (chosen) document.cookie = signupTypeCookie(chosen);
      }}
      className={cx(pillBase, pillSize.lg, pill.oatmeal, "w-full")}
    >
      <GoogleMark size={17} />
      {t(locale, "auth.google")}
    </a>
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
