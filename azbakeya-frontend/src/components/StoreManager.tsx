"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { CheckIcon, PlusIcon, SpinnerIcon, TrashIcon } from "@/components/icons";
import { fieldErrors } from "@/components/AuthForms";
import { useShake } from "@/lib/motion";
import { useSession } from "@/components/session";
import { districtsOf } from "@/components/use-locations";
import { ApiError, apiGet, apiMutate } from "@/lib/api";
import { normalisePhone } from "@/lib/phone";
import type { Locations } from "@/lib/live-locations";
import { workingHoursPayload, workingHoursText, type ApiBranch } from "@/lib/store-hours";
import { cx, field, label, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { t } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";

const EMPTY_BRANCH = {
  name: "",
  governorate: "",
  district: "",
  street: "",
  hours: "",
  phone: "",
  directions: "",
};

/**
 * The store the signed-in bookstore account actually owns: name, description, the WhatsApp number
 * buyers reach it on, and its branches. Every save goes through the API, so what is shown here is
 * what the public store page reads.
 *
 * The field rules are the API's own (store name 2-120 characters, description under 2000, a branch
 * needs a street address and a district that exists, a phone must be dialable), so a save is
 * refused here with the same wording the server would use rather than after a round trip.
 */
export function StoreManager({
  storeName,
  bio,
  contact,
  branches: initialBranches,
  locations,
  activeListings,
}: {
  storeName: string;
  bio: string;
  contact: string;
  branches: ApiBranch[];
  locations: Locations;
  activeListings: number;
}) {
  const router = useRouter();
  const { refresh } = useSession();
  const locale = useLocale();
  const tr = (id: Parameters<typeof t>[1]) => t(locale, id);

  const [form, setForm] = useState({ name: storeName, contact, bio });
  const [savedContact, setSavedContact] = useState(contact);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);

  // The shop's short address. It is shown before it is changed, and checked as it is typed, so the
  // shop never presses save to find out the address is taken.
  const [handle, setHandle] = useState<{ slug: string | null; canChange: boolean } | null>(null);
  const [handleDraft, setHandleDraft] = useState("");
  const [handleCheck, setHandleCheck] = useState<{ slug: string; available: boolean; suggestion: string | null } | null>(null);
  const [handleState, setHandleState] = useState<"idle" | "saving" | "saved">("idle");
  const [handleError, setHandleError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    apiGet<{ slug: string | null; canChange: boolean }>("/api/bookstores/me/slug").then((answer) => {
      if (!live || !answer) return;
      setHandle(answer);
      setHandleDraft(answer.slug ?? "");
    });
    return () => {
      live = false;
    };
  }, []);

  // Typing is checked after a pause, not on every keystroke.
  useEffect(() => {
    // Nothing to check while the box still holds the shop's own address. No state is cleared here:
    // the line that prints the answer only prints one whose slug is what is in the box.
    if (!handle || !handleDraft || handleDraft === handle.slug) return;
    let live = true;
    const timer = setTimeout(() => {
      apiGet<{ slug: string; available: boolean; suggestion: string | null }>(
        `/api/bookstores/slug-available?slug=${encodeURIComponent(handleDraft)}`,
      ).then((answer) => {
        if (live && answer) setHandleCheck(answer);
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [handleDraft, handle]);

  async function saveHandle() {
    if (!handle || handleState === "saving") return;
    setHandleState("saving");
    setHandleError(null);
    try {
      const answer = await apiMutate<{ slug: string }>("/api/bookstores/me/slug", "PUT", { slug: handleDraft });
      setHandle({ slug: answer.slug, canChange: false });
      setHandleDraft(answer.slug);
      setHandleState("saved");
      router.refresh();
    } catch (cause) {
      setHandleError(cause instanceof ApiError ? cause.message : tr("reserve.error"));
      setHandleState("idle");
    }
  }

  const [branches, setBranches] = useState<ApiBranch[]>(initialBranches);
  const [draft, setDraft] = useState(EMPTY_BRANCH);
  const [branchErrors, setBranchErrors] = useState<Record<string, string>>({});
  const [branchPending, setBranchPending] = useState(false);
  const [branchSaved, setBranchSaved] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  // one shake per refused submit: the store card, then the branch form
  const { ref: storeRef, shake: shakeStore } = useShake<HTMLElement>();
  const { ref: branchRef, shake: shakeBranch } = useShake<HTMLFormElement>();

  const districts = districtsOf(locations, draft.governorate);

  /** The API's field names land on the field they belong to. */
  function storeErrors(cause: unknown): Record<string, string> {
    const raw = fieldErrors(cause);
    const mapped: Record<string, string> = {};
    for (const [key, message] of Object.entries(raw)) {
      mapped[key === "whatsappNumber" ? "phone" : key] = message;
    }
    return mapped;
  }

  async function saveStore() {
    const next: Record<string, string> = {};
    const name = form.name.trim();
    const description = form.bio.trim();
    const phone = form.contact.trim();

    if (name.length < 2) next.storeName = tr("store.errName");
    else if (name.length > 120) next.storeName = tr("store.errNameLong");
    if (description.length > 2000)
      next.bio = tr("store.errBioLong");
    // The same rule the link builder applies: if it cannot open a chat, it is not saved.
    if (phone && !normalisePhone(phone))
      next.phone = tr("store.errPhone");

    setErrors(next);
    if (Object.keys(next).length > 0) {
      shakeStore();
      return;
    }

    setPending(true);
    try {
      await apiMutate("/api/bookstores/me", "PUT", {
        storeName: name,
        bio: description,
      });

      // The store's contact is the account's WhatsApp number, which is what the public store page
      // and every listing show, so it is saved on the account rather than in a second column.
      if (phone !== savedContact) {
        await apiMutate("/api/users/me", "PATCH", { whatsappNumber: phone });
        setSavedContact(phone);
      }

      await refresh();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (cause) {
      setErrors(storeErrors(cause));
      shakeStore();
    } finally {
      setPending(false);
    }
  }

  async function addBranch(event: FormEvent) {
    event.preventDefault();

    const next: Record<string, string> = {};
    const street = draft.street.trim();
    const phone = draft.phone.trim();
    const hours = draft.hours.trim();
    const directions = draft.directions.trim();
    const district = districts.find((item) => item.name === draft.district);

    if (!street) next.streetAddress = tr("store.errStreet");
    // The district picker is filtered by governorate, so a chosen district is always inside it.
    if (!district) next.districtId = tr("store.errDistrict");
    if (phone && !normalisePhone(phone))
      next.phone = tr("store.errPhone");

    setBranchErrors(next);
    if (Object.keys(next).length > 0) {
      shakeBranch();
      return;
    }

    setBranchPending(true);
    try {
      const created = await apiMutate<ApiBranch>(
        "/api/bookstores/me/branches",
        "POST",
        {
          label: draft.name.trim() || null,
          streetAddress: street,
          districtId: district?.id ?? null,
          phone: phone ? normalisePhone(phone) : null,
          workingHours: hours ? workingHoursPayload(hours) : null,
          // The API's own ceiling for this note; refused here first so a long paste does not
          // come back as a round trip.
          directions: directions ? directions.slice(0, 1200) : null,
        },
      );

      setBranches((current) => [...current, created]);
      setDraft(EMPTY_BRANCH);
      setBranchSaved(created.id);
      window.setTimeout(() => setBranchSaved(null), 2500);
      router.refresh();
    } catch (cause) {
      setBranchErrors(storeErrors(cause));
      shakeBranch();
    } finally {
      setBranchPending(false);
    }
  }

  async function removeBranch(branch: ApiBranch) {
    setRemovingId(branch.id);
    try {
      await apiMutate(`/api/bookstores/me/branches/${branch.id}`, "DELETE");
      setBranches((current) => current.filter((item) => item.id !== branch.id));
      setConfirmingId(null);
      setBranchErrors({});
      router.refresh();
    } catch (cause) {
      setBranchErrors(storeErrors(cause));
    } finally {
      setRemovingId(null);
    }
  }

  function placeOf(branch: ApiBranch): string {
    const district = locations.districts.find((item) => item.id === branch.districtId);
    const governorate = district
      ? locations.governorates.find((item) => item.id === district.governorateId)?.name
      : undefined;
    return [branch.streetAddress, district?.name, governorate]
      .filter(Boolean)
      .join(locale === "ar" ? "، " : ", ");
  }

  return (
    <div className="space-y-4">
      <section ref={storeRef} className="border border-rule bg-white p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("store.heading")}</h2>
          <p className="text-[11.5px] text-taupe tabular-nums">
            {locale === "ar" ? (
              <>
                {`${tr("store.activeListings")}: ${activeListings}`}
              </>
            ) : (
              <>
                {activeListings} active {activeListings === 1 ? "listing" : "listings"}
              </>
            )}
          </p>
        </div>

        {errors.form && (
          <p
            role="alert"
            className="mt-4 border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral"
          >
            {errors.form}
          </p>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="store-name" className={label}>
              {tr("store.name")}
            </label>
            <input
              id="store-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              aria-invalid={Boolean(errors.storeName)}
            />
            {errors.storeName && (
              <p className="mt-1.5 text-[12px] text-coral">{errors.storeName}</p>
            )}
          </div>
          <div>
            <label htmlFor="store-phone" className={label}>
              {tr("store.phone")}
            </label>
            <input
              id="store-phone"
              type="tel"
              inputMode="tel"
              value={form.contact}
              onChange={(event) => setForm({ ...form, contact: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              aria-invalid={Boolean(errors.phone)}
            />
            {errors.phone ? (
              <p className="mt-1.5 text-[12px] text-coral">{errors.phone}</p>
            ) : (
              <p className="mt-1.5 text-[12px] text-taupe">{tr("store.phoneHint")}</p>
            )}
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="store-bio" className={label}>
            {tr("store.bio")}
          </label>
          <textarea
            id="store-bio"
            rows={3}
            value={form.bio}
            onChange={(event) => setForm({ ...form, bio: event.target.value })}
            className={cx(field, "placeholder:text-muted/70")}
            aria-invalid={Boolean(errors.bio)}
          />
          {errors.bio && (
            <p className="mt-1.5 text-[12px] text-coral">{errors.bio}</p>
          )}
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void saveStore()}
            disabled={pending}
            className={cx(pillBase, pillSize.md, pill.accent)}
          >
            {pending && <SpinnerIcon size={14} />}
            {pending ? tr("store.saving") : tr("store.save")}
          </button>
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-sage-ink">
              <CheckIcon size={14} />
              {tr("store.saved")}
            </span>
          )}
        </div>
      </section>

      {handle && (
        <section className="border border-rule bg-white p-5">
          <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("store.handle")}</h2>
          <p className="mt-1.5 text-[13px] text-taupe">
            {/* A shop whose address is still null printed "azbakeya.com/s/null" and called it its
                address. It has none yet, and the sentence says so instead. */}
            {handle.slug
              ? tr("store.handleHint").replace("{slug}", handle.slug)
              : tr("store.handleNone")}
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="text-[13px] text-taupe" dir="ltr">
              azbakeya.com/s/
            </span>
            <input
              value={handleDraft}
              onChange={(event) => {
                setHandleDraft(event.target.value);
                setHandleState("idle");
              }}
              disabled={!handle.canChange}
              dir="ltr"
              aria-label={tr("store.handle")}
              placeholder={tr("store.handlePlaceholder")}
              className={cx(field, "flex-1 text-start disabled:opacity-60")}
            />
            <button
              type="button"
              onClick={() => void saveHandle()}
              disabled={!handle.canChange || (handle.slug !== null && handleDraft === handle.slug) || handleState === "saving"}
              className={cx(pillBase, pillSize.md, pill.accent, "disabled:opacity-50")}
            >
              {handleState === "saving" ? tr("store.handleSaving") : tr("store.handleSave")}
            </button>
          </div>
          {!handle.canChange && handle.slug !== null && (
            <p className="mt-2 text-[12.5px] text-taupe">{tr("store.handleOneChange")}</p>
          )}
          {handle.canChange && handleCheck && handleCheck.slug !== handle.slug && (
            <p className={cx("mt-2 text-[12.5px]", handleCheck.available ? "text-sage-ink" : "text-accent")}>
              {handleCheck.available
                ? tr("store.handleFree")
                : handleCheck.suggestion
                  ? tr("store.handleSuggestion").replace("{slug}", handleCheck.suggestion)
                  : tr("store.handleTaken")}
            </p>
          )}
          {handleError && (
            <p role="alert" className="mt-2 text-[12.5px] text-accent">
              {handleError}
            </p>
          )}
          {handleState === "saved" && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-[12.5px] text-sage-ink">
              <CheckIcon size={14} />
              {tr("store.handleSaved")}
            </p>
          )}
        </section>
      )}

      <section ref={storeRef} className="border border-rule bg-white p-5">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("store.branches")}</h2>
        <p className="mt-1.5 text-[13px] text-taupe">{tr("store.branchesHint")}</p>

        {branchErrors.form && (
          <p
            role="alert"
            className="mt-4 border border-coral/40 bg-coral/8 px-3 py-2 text-[12.5px] font-medium text-coral"
          >
            {branchErrors.form}
          </p>
        )}

        {branches.length === 0 ? (
          <p className="mt-4 bg-oatmeal px-4 py-6 text-start text-[13px] text-taupe">
            {tr("store.noBranches")}
          </p>
        ) : (
          <ul className="mt-4 space-y-2.5">
            {branches.map((branch) => {
              const hours = workingHoursText(branch.workingHours);
              return (
                <li
                  key={branch.id}
                  className="flex items-start justify-between gap-3 bg-oatmeal px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-charcoal">
                      {branch.label || tr("store.mainBranch")}
                      {branchSaved === branch.id && (
                        <span className="ml-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-sage-ink">
                          <CheckIcon size={12} />
                          {tr("store.added")}
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-taupe">{placeOf(branch)}</p>
                    {hours && <p className="mt-0.5 text-[12px] text-taupe">{hours}</p>}
                    {branch.directions && (
                      <p dir="auto" className="mt-1.5 border-s border-rule ps-2.5 text-[12px] leading-[1.8] text-taupe">
                        {branch.directions}
                      </p>
                    )}
                    {branch.phone && (
                      <p className="mt-0.5 text-[12px] text-taupe tabular-nums">
                        {/* A number led by "+" in a right-to-left line puts the plus at the far
                            end unless it is fenced as one left-to-right run. */}
                        {locale === "ar" ? `\u2066${branch.phone}\u2069` : branch.phone}
                      </p>
                    )}
                  </div>

                  {confirmingId === branch.id ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void removeBranch(branch)}
                        disabled={removingId === branch.id}
                        className={cx(pillBase, pillSize.sm, pill.coral)}
                      >
                        {removingId === branch.id ? tr("store.removing") : tr("store.remove")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className={cx(pillBase, pillSize.sm, pill.ghost)}
                      >
                        {tr("store.keep")}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingId(branch.id)}
                      aria-label={
                        locale === "ar"
                          ? `احذف فرع ${branch.label ?? "هذا الفرع"}`
                          : `Remove ${branch.label ?? "this"} branch`
                      }
                      className="flex size-8 shrink-0 items-center justify-center text-coral transition-colors duration-[140ms] hover:bg-coral/10"
                    >
                      <TrashIcon size={15} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <form ref={branchRef} className="mt-5 grid gap-3 sm:grid-cols-2" onSubmit={addBranch} noValidate>
          <div>
            <label htmlFor="branch-name" className={label}>
              {tr("store.branchName")}
            </label>
            <input
              id="branch-name"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              placeholder={tr("store.branchNamePlaceholder")}
            />
          </div>
          <div>
            <label htmlFor="branch-street" className={label}>
              {tr("store.street")}
            </label>
            <input
              id="branch-street"
              value={draft.street}
              onChange={(event) => setDraft({ ...draft, street: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              placeholder={tr("store.streetPlaceholder")}
              aria-invalid={Boolean(branchErrors.streetAddress)}
            />
            {branchErrors.streetAddress && (
              <p className="mt-1.5 text-[12px] text-coral">{branchErrors.streetAddress}</p>
            )}
          </div>
          <div>
            <label htmlFor="branch-governorate" className={label}>
              {tr("store.governorate")}
            </label>
            <select
              id="branch-governorate"
              value={draft.governorate}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  governorate: event.target.value,
                  district: districtsOf(locations, event.target.value)[0]?.name ?? "",
                })
              }
              className={cx(field, "placeholder:text-muted/70")}
            >
              <option value="">{tr("store.choose")}</option>
              {locations.governorates.map((governorate) => (
                <option key={governorate.id} value={governorate.name}>
                  {governorate.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="branch-district" className={label}>
              {tr("store.district")}
            </label>
            <select
              id="branch-district"
              value={draft.district}
              onChange={(event) => setDraft({ ...draft, district: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              aria-invalid={Boolean(branchErrors.districtId)}
            >
              <option value="">{tr("store.choose")}</option>
              {districts.map((district) => (
                <option key={district.id} value={district.name}>
                  {district.name}
                </option>
              ))}
            </select>
            {branchErrors.districtId && (
              <p className="mt-1.5 text-[12px] text-coral">{branchErrors.districtId}</p>
            )}
          </div>
          <div>
            <label htmlFor="branch-hours" className={label}>
              {tr("store.hours")}
            </label>
            <input
              id="branch-hours"
              value={draft.hours}
              onChange={(event) => setDraft({ ...draft, hours: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              placeholder={tr("store.hoursPlaceholder")}
            />
          </div>
          <div>
            <label htmlFor="branch-phone" className={label}>
              {tr("store.branchPhone")}
            </label>
            <input
              id="branch-phone"
              type="tel"
              inputMode="tel"
              value={draft.phone}
              onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              aria-invalid={Boolean(branchErrors.phone)}
            />
            {branchErrors.phone && (
              <p className="mt-1.5 text-[12px] text-coral">{branchErrors.phone}</p>
            )}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="branch-directions" className={label}>
              {tr("store.directions")}
            </label>
            <textarea
              id="branch-directions"
              rows={3}
              maxLength={1200}
              value={draft.directions}
              onChange={(event) => setDraft({ ...draft, directions: event.target.value })}
              className={cx(field, "placeholder:text-muted/70")}
              placeholder={tr("store.directionsPlaceholder")}
            />
            <p className="mt-1.5 text-[12px] text-taupe">{tr("store.directionsHint")}</p>
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={branchPending}
              className={cx(pillBase, pillSize.md, pill.outline)}
            >
              {branchPending ? <SpinnerIcon size={14} /> : <PlusIcon size={16} />}
              {branchPending ? tr("store.adding") : tr("store.addBranch")}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
