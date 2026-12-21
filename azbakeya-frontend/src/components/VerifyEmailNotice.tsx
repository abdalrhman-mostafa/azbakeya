"use client";

/**
 * The "confirm your email" notice on the dashboard and the sell page.
 *
 * It is a prompt, not a gate: an account with an unconfirmed address publishes exactly as it
 * always did. The notice asks once per visit, can be put away for the rest of the browser session,
 * and disappears on its own the moment the address is confirmed. The resend call is the existing
 * endpoint, which is rate limited with the rest of the auth routes, so the button cannot be used to
 * send mail in a loop.
 */

import { useEffect, useState } from "react";
import { apiGet, apiMutate, ApiError } from "@/lib/api";
import { AlertIcon, CheckIcon, SpinnerIcon, XIcon } from "@/components/icons";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

/** Session scope: put away for this visit, back on the next one while the address is unconfirmed. */
const DISMISSED_KEY = "azb-verify-email-dismissed";

type State = "loading" | "hidden" | "shown" | "sending" | "sent" | "error";

export function VerifyEmailNotice({ className }: { className?: string }) {
  const [state, setState] = useState<State>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    apiGet<{ user: { email: string | null; emailVerified: boolean } }>("/api/auth/me").then(
      (body) => {
        if (cancelled) return;
        // Put away for this browser session, signed out, or already confirmed: nothing to say.
        if (
          window.sessionStorage.getItem(DISMISSED_KEY) === "1" ||
          !body?.user.email ||
          body.user.emailVerified
        ) {
          setState("hidden");
          return;
        }
        setEmail(body.user.email);
        setState("shown");
      },
    );

    return () => {
      cancelled = true;
    };
  }, []);

  function dismiss() {
    window.sessionStorage.setItem(DISMISSED_KEY, "1");
    setState("hidden");
  }

  async function resend() {
    setState("sending");
    setMessage(null);

    try {
      const body = await apiMutate<{ sent: boolean; alreadyVerified: boolean }>(
        "/api/auth/email/verify/request",
        "POST",
      );
      if (body.alreadyVerified) {
        setState("hidden");
        return;
      }
      if (body.sent) {
        setState("sent");
        return;
      }
      setState("error");
      setMessage("The email could not be sent just now. Try again in a minute.");
    } catch (cause: unknown) {
      setState("error");
      setMessage(
        cause instanceof ApiError && cause.status === 429
          ? "A few links have gone out already. Wait a minute before asking for another."
          : "The email could not be sent just now. Try again in a minute.",
      );
    }
  }

  if (state === "loading" || state === "hidden") return null;

  return (
    <section
      aria-label="Confirm your email address"
      className={cx("border border-rule-2 bg-cream-2", className)}
    >
      <div className="flex flex-wrap items-start gap-4 px-4 py-4 sm:px-5">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center border border-rule-2 text-accent">
          {state === "sent" ? <CheckIcon size={16} /> : <AlertIcon size={16} />}
        </span>

        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <p className="text-[9.5px] font-medium tracking-[0.2em] uppercase text-accent">
            {state === "sent" ? "Confirmation sent" : "Email not confirmed"}
          </p>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed break-words text-brown">
            {state === "sent" ? (
              <>
                A new link is on its way to {email}. It is good for a day, and the address is
                confirmed as soon as you open it.
              </>
            ) : (
              <>
                We have not confirmed {email} yet. Confirming it is what lets a password reset and
                a buyer&rsquo;s reply reach you, and it keeps the account recoverable if you ever
                lose the password. You can keep listing either way.
              </>
            )}
          </p>
          {message && (
            <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
              {message}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {state !== "sent" && (
            <button
              type="button"
              onClick={resend}
              disabled={state === "sending"}
              className={cx(pillBase, pillSize.md, pill.oatmeal)}
            >
              {state === "sending" && <SpinnerIcon size={15} className="animate-spin" />}
              {state === "sending" ? "Sending…" : "Resend the link"}
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss this notice"
            className="flex size-11 items-center justify-center border border-transparent text-muted transition-colors duration-[140ms] ease-out hover:border-rule hover:text-brown"
          >
            <XIcon size={16} />
          </button>
        </div>
      </div>
    </section>
  );
}
