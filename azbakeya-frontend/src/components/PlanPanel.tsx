"use client";

import { useState } from "react";
import { cx, field, label, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * The plan an account is on, and the two decisions the console makes about it: grant one, or end it.
 *
 * A plan is what an account may keep published, and it belongs to the account, not to its type: a
 * person and a shop are asked the same question here. English only, like the rest of the console.
 *
 * Both decisions write a row to the moderation record with the administrator's reason, so a plan
 * that changed can be traced to who changed it and why. Ending a plan is the one that can cost a
 * seller room, so it asks for the account's email as well as a reason; granting asks for the reason
 * and shows exactly what the account gets.
 */

export type PlanState = {
  published: number;
  cap: number | null;
  planCode: string | null;
  planName: string | null;
  endsAt: string | null;
};

export type PlanOption = { code: string; name: string; priceEgp: number; listingCap: number | null };

function day(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value));
}

function room(cap: number | null) {
  return cap === null ? "no ceiling" : `ceiling ${cap}`;
}

export function PlanPanel({
  name, email, state, catalogue, onGrant, onRevoke, busy,
}: {
  name: string;
  email: string | null;
  state: PlanState | null;
  catalogue: PlanOption[];
  onGrant: (planCode: string, days: number, reason: string) => Promise<void>;
  onRevoke: (reason: string) => Promise<void>;
  busy: boolean;
}) {
  const [mode, setMode] = useState<"grant" | "revoke" | null>(null);
  const [planCode, setPlanCode] = useState("");
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function reset() {
    setMode(null);
    setPlanCode("");
    setDays("30");
    setReason("");
    setTyped("");
    setError(null);
  }

  const chosen = catalogue.find((plan) => plan.code === planCode) ?? null;
  const daysNumber = Number(days);
  const daysOk = Number.isInteger(daysNumber) && daysNumber >= 1 && daysNumber <= 3650;
  const canGrant = Boolean(chosen) && daysOk && reason.trim().length >= 3 && !saving;
  const canRevoke =
    reason.trim().length >= 3 &&
    typed.trim().toLowerCase() === (email ?? "").toLowerCase() &&
    typed.trim().length > 0 &&
    !saving;

  return (
    <div className="mt-4 border border-rule px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[14px] font-medium text-charcoal">Plan</h3>
        {state === null ? (
          <span className="text-[12.5px] text-taupe">Reading the account…</span>
        ) : (
          <>
            <span className="text-[12.5px] text-taupe">
              {state.planName ? (
                <>
                  {state.planName} · ends {state.endsAt ? day(state.endsAt) : "—"}
                </>
              ) : (
                "No plan"
              )}
            </span>
            <span className="text-[12.5px] tabular-nums text-taupe">
              {state.published} published · {room(state.cap)}
            </span>
          </>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || state === null || catalogue.length === 0}
          onClick={() => { reset(); setMode("grant"); }}
          className={cx(pillBase, pillSize.md, pill.outline)}
        >
          Grant a plan…
        </button>
        <button
          type="button"
          disabled={busy || !state?.planCode}
          onClick={() => { reset(); setMode("revoke"); }}
          className={cx(pillBase, pillSize.md, pill.outline)}
        >
          End the plan
        </button>
      </div>

      {mode === "grant" && (
        <div className="mt-3 border border-rule bg-oatmeal/60 px-4 py-3">
          <p className="text-[14px] font-medium text-charcoal">Put {name} on a plan?</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
            A plan raises what this account may keep published. It does not touch a book that is already live, and
            it does not take one down: it only decides whether a new book can be published.
          </p>

          <div className="mt-3 space-y-1.5">
            {catalogue.map((plan) => (
              <label key={plan.code} className="flex cursor-pointer items-baseline gap-2 text-[13px] text-charcoal">
                <input
                  type="radio"
                  name="plan"
                  checked={planCode === plan.code}
                  onChange={() => setPlanCode(plan.code)}
                />
                <span className="font-medium">{plan.name}</span>
                <span className="tabular-nums text-taupe">{plan.priceEgp} EGP</span>
                <span className="text-taupe">· {room(plan.listingCap)}</span>
              </label>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="w-[7rem]">
              <span className={label}>Days</span>
              <input
                className={field}
                value={days}
                inputMode="numeric"
                onChange={(event) => setDays(event.target.value.replace(/[^0-9]/g, ""))}
              />
            </label>
            <label className="min-w-[14rem] flex-1">
              <span className={label}>Why</span>
              <input
                className={field}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="A sentence for the record"
              />
            </label>
          </div>

          {chosen && daysOk && (
            <p className="mt-2 text-[12px] text-taupe">
              {chosen.listingCap === null
                ? `${name} can publish without a ceiling for ${daysNumber} ${daysNumber === 1 ? "day" : "days"}, starting today.`
                : `${name} can keep up to ${chosen.listingCap} published books for ${daysNumber} ${daysNumber === 1 ? "day" : "days"}, starting today.`}
            </p>
          )}
          {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canGrant}
              className={cx(pillBase, pillSize.md, pill.accent)}
              onClick={() => {
                if (!chosen) return;
                setError(null);
                setSaving(true);
                onGrant(chosen.code, daysNumber, reason.trim())
                  .then(reset)
                  .catch((cause) => setError(cause instanceof Error ? cause.message : "That did not work."))
                  .finally(() => setSaving(false));
              }}
            >
              {saving ? "Saving…" : chosen ? `Yes, put them on ${chosen.name}` : "Choose a plan first"}
            </button>
            <button type="button" onClick={reset} className={cx(pillBase, pillSize.md, pill.outline)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === "revoke" && state && (
        <div className="mt-3 border border-coral/60 bg-oatmeal/60 px-4 py-3">
          <p className="text-[14px] font-medium text-charcoal">End {name}&rsquo;s plan now?</p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-taupe">
            The plan ends today instead of {state.endsAt ? day(state.endsAt) : "its end date"}, and the ceiling drops
            back to 25 published books. Every book that is already published stays published and nothing is hidden;
            what changes is whether another one can be published.
          </p>
          <label className="mt-3 block">
            <span className={label}>Type the account email to confirm: {email ?? "this account has no email"}</span>
            <input
              className={field}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder={email ?? ""}
              autoComplete="off"
            />
          </label>
          <label className="mt-3 block">
            <span className={label}>Why</span>
            <input
              className={field}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="A sentence for the record"
            />
          </label>
          {error && <p className="mt-2 text-[12px] text-coral">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!canRevoke}
              className={cx(pillBase, pillSize.md, pill.accent)}
              onClick={() => {
                setError(null);
                setSaving(true);
                onRevoke(reason.trim())
                  .then(reset)
                  .catch((cause) => setError(cause instanceof Error ? cause.message : "That did not work."))
                  .finally(() => setSaving(false));
              }}
            >
              {saving ? "Saving…" : "Yes, end the plan"}
            </button>
            <button type="button" onClick={reset} className={cx(pillBase, pillSize.md, pill.outline)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
