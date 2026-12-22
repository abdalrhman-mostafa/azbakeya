"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { CheckIcon, SpinnerIcon } from "@/components/icons";
import { passwordProblem } from "@/components/AuthForms";
import { apiMutate, ApiError } from "@/lib/api";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";

function Notice({ tone, children }: { tone: "good" | "bad"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "bad" ? "alert" : "status"}
      className={cx(
        "border px-3 py-2.5 text-[12.5px] leading-relaxed",
        tone === "good"
          ? "border-rule-2 bg-cream-2 text-brown-2"
          : "border-accent/40 bg-accent/8 text-accent",
      )}
    >
      {children}
    </p>
  );
}

/** Ask for the reset link. The answer is the same whether or not the address is registered. */
export function ForgotPasswordForm() {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.includes("@")) {
      setError("Enter the email you signed up with.");
      return;
    }

    setError(null);
    setPending(true);
    try {
      await apiMutate("/api/auth/password/forgot", "POST", { email: email.trim() });
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request did not send. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="space-y-4">
        <Notice tone="good">
          If that address has an Azbakeya account, a reset link is on its way. It works once and
          expires in an hour.
        </Notice>
        <p className="text-[13px] leading-relaxed text-muted">
          Nothing arrived? Check the spam folder, then try again in a few minutes. The link is only
          sent to the address on the account.
        </p>
        <Link href="/login" className={cx(pillBase, pillSize.md, pill.oatmeal, "w-full")}>
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="forgot-email" className={label}>
          Email
        </label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={field}
          placeholder="you@example.com"
        />
      </div>

      {error && <Notice tone="bad">{error}</Notice>}

      <button type="submit" disabled={pending} className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}>
        {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
        {pending ? "Sending…" : tr("auth.sendLink")}
      </button>

      <p className="text-center text-[13px] text-muted">
        <Link href={hrefFor(locale, "/login")} className="font-semibold text-brown hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

/** Choose the new password. The token in the address is the only credential. */
export function ResetPasswordForm({ token }: { token: string | null }) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <Notice tone="bad">
        This page needs the link from the email. Open the newest reset email, or{" "}
        <Link href="/forgot-password" className="font-semibold underline">
          ask for another link
        </Link>
        .
      </Notice>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const weak = passwordProblem(password);
    if (weak) {
      setError(weak);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords are not the same.");
      return;
    }

    setError(null);
    setPending(true);
    try {
      await apiMutate("/api/auth/password/reset", "POST", { token, password });
      setDone(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "The password was not changed. Ask for a new link and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4">
        <div className="text-center">
          <span className="mx-auto flex size-12 items-center justify-center bg-cream-2 text-brown">
            <CheckIcon size={22} />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-brown">Password changed</p>
          <p className="mt-1.5 text-[13px] text-muted">
            Every other device is signed out. Sign in with the new password.
          </p>
        </div>
        <Link href="/login" className={cx(pillBase, pillSize.md, pill.accent, "w-full")}>
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor="reset-password" className={label}>
          New password
        </label>
        <input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={field}
          placeholder="At least 8 characters, a letter and a digit"
        />
      </div>
      <div>
        <label htmlFor="reset-confirm" className={label}>
          Repeat it
        </label>
        <input
          id="reset-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          className={field}
        />
      </div>

      {error && <Notice tone="bad">{error}</Notice>}

      <button type="submit" disabled={pending} className={cx(pillBase, pillSize.lg, pill.accent, "w-full")}>
        {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
        {pending ? "Saving…" : tr("auth.setPassword")}
      </button>
    </form>
  );
}

/** The confirmation link's landing page: it spends the token the moment it loads, once. */
export function VerifyEmailPanel({ token }: { token: string | null }) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  // A page opened without a token is already in its failed state on the first render, so nothing
  // has to be set from inside the effect.
  const [state, setState] = useState<"checking" | "ok" | "failed">(token ? "checking" : "failed");
  const [message, setMessage] = useState<string | null>(
    token ? null : "This page needs the link from the email.",
  );

  useEffect(() => {
    if (!token) return;

    let cancelled = false;
    apiMutate("/api/auth/email/verify/confirm", "POST", { token })
      .then(() => {
        if (!cancelled) setState("ok");
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setState("failed");
        setMessage(
          cause instanceof ApiError
            ? cause.message
            : "The link could not be confirmed. Ask for a new one from your profile.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  if (state === "checking") {
    return (
      <p className="flex items-center gap-2 text-[13.5px] text-muted">
        <SpinnerIcon size={16} className="animate-spin" />
        Confirming this address…
      </p>
    );
  }

  if (state === "ok") {
    return (
      <div className="space-y-4">
        <div className="text-center">
          <span className="mx-auto flex size-12 items-center justify-center bg-cream-2 text-brown">
            <CheckIcon size={22} />
          </span>
          <p className="mt-3 text-[15px] font-semibold text-brown">{tr("auth.confirmed")}</p>
          <p className="mt-1.5 text-[13px] text-muted">
            A password reset can now reach you, and buyers see the account as confirmed.
          </p>
        </div>
        <Link href={hrefFor(locale, "/dashboard")} className={cx(pillBase, pillSize.md, pill.accent, "w-full")}>
          Go to my dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Notice tone="bad">
        {message ?? "The link could not be confirmed."} Links work once and expire after 24 hours.
      </Notice>
      <p className="text-[13px] leading-relaxed text-muted">
        Sign in, then send a fresh link from My profile.
      </p>
      <Link href={hrefFor(locale, "/login")} className={cx(pillBase, pillSize.md, pill.oatmeal, "w-full")}>
        Sign in
      </Link>
    </div>
  );
}
