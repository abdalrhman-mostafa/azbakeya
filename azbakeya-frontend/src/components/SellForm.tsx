"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookLookup } from "@/components/BookLookup";
import type { BookCandidate } from "@/app/lookup/books/route";
import { CheckIcon, ScanIcon, UploadIcon, XIcon } from "@/components/icons";
import { ApiError, apiMutate } from "@/lib/api";
import {
  FIELD_IDS,
  firstInvalidField,
  isbn13From,
  mapApiFieldErrors,
  orderIssues,
  validateListing,
  type FieldErrors,
  type FieldKey,
  type Issue,
} from "@/lib/listing-form";
import { uploadListingPhoto } from "@/lib/listing-photos";
import { CONDITION_IDS, LANGUAGE_IDS, TYPE_IDS } from "@/lib/live-query";
import { facebookHref, whatsAppHref } from "@/lib/contact";
import type { ApiGenre } from "@/lib/live";
import { BookCover } from "@/components/BookCover";
import { IsbnScanner } from "@/components/IsbnScanner";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { useShake } from "@/lib/motion";
import type { Locations } from "@/lib/live-locations";
import type {
  BookLanguage,
  BookListing,
  Condition,
  Genre,
  ListingType,
  PlateTone,
} from "@/data/types";
import { cx, field, label, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";

const CONDITIONS: Condition[] = ["New", "Like New", "Good", "Acceptable"];
const LISTING_TYPES: ListingType[] = ["For Sale", "Exchange", "Sale or Exchange"];

/** What the upload helper's status means, so the Arabic page can say it in its own words. */
const PHOTO_ERROR_KEYS: Record<number, StringId> = {
  503: "photo.errStorage",
  409: "photo.errFull",
  413: "photo.errLarge",
  403: "photo.errExpired",
  0: "photo.errOffline",
};
const LANGUAGES: BookLanguage[] = ["English", "Arabic", "French", "German"];

/** The plate tone the database derives from the condition, mirrored here for the live preview. */
const PLATE_TONE_BY_CONDITION: Record<Condition, PlateTone> = {
  New: "new",
  "Like New": "like-new",
  Good: "good",
  Acceptable: "acceptable",
};

/** The API speaks ar/en/fr/de; the form shows the language names. */
function languageName(code: string | null | undefined): BookLanguage | null {
  switch ((code ?? "").toLowerCase().slice(0, 2)) {
    case "ar":
      return "Arabic";
    case "en":
      return "English";
    case "fr":
      return "French";
    case "de":
      return "German";
    default:
      return null;
  }
}

/** A conservative genre guess from the lookup's subject list; the seller can change it. */
function genreFromSubjects(subjects: string[] | undefined): Genre | null {
  const text = (subjects ?? []).join(" ").toLowerCase();
  if (/history|historical/.test(text)) return "History";
  if (/juvenile|children|picture book/.test(text)) return "Children";
  if (/education|study aids|textbook|teaching/.test(text)) return "Education";
  if (/self-help|psychology|personal growth/.test(text)) return "Self-Development";
  if (/science|mathematics|technology|computers/.test(text)) return "Science";
  if (/fiction|novel|literature|poetry/.test(text)) return "Fiction";
  return null;
}

interface LookupState {
  status: "idle" | "loading" | "found" | "missing" | "error";
  message?: string;
}

interface Photo {
  id: string;
  /** Absent on a photo that is already saved on the listing. */
  file?: File;
  /** What the seller sees: a local blob before saving, the stored URL after. */
  previewUrl: string;
  progress: number;
  status: "pending" | "uploading" | "done" | "failed";
  error?: string;
  /** The photo's id on the listing, for one that is already saved. */
  remoteId?: string;
}

/** The API's own cap (Storage:MaxPhotosPerListing), so the picker cannot promise more than it takes. */
const MAX_PHOTOS = 8;

export function SellForm({
  initial,
  locations,
  genres,
  contact,
  homeDistrictId,
  limits,
}: {
  /**
   * The seller's own listing when this is the edit page. The page loads it and refuses one that
   * belongs to somebody else, so an empty form can never post a second copy of it.
   */
  initial?: BookListing;
  locations: Locations;
  /** The whole taxonomy, from GET /api/genres. The select is built from it, not from a copy. */
  genres: ApiGenre[];
  /** What buyers currently see for this seller, so the form can show and update it. */
  contact?: { whatsapp: string | null; facebook: string | null };
  /** The district on the seller's own account, which is where most of their books are. */
  homeDistrictId?: number | null;
  /**
   * How many books this account may keep published, and how many it has. Shown before the form,
   * because a ceiling a seller only meets at the end of a form is a refusal they cannot plan for.
   */
  limits?: { cap: number | null; published: number; remaining: number | null };
}) {
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const fill = (text: string, n: number, cap: number) =>
    text.replace("{n}", String(n)).replace("{cap}", String(cap));
  const router = useRouter();
  // Editing patches the listing that was loaded; a new listing is posted.
  const existing = initial;

  const governorateNames = locations.governorates.map((item) => item.name);

  // The seller's own district is where most of their books are, so a new listing starts there
  // instead of at the first district in the country. The picker still offers every other one.
  const homeDistrict = homeDistrictId
    ? locations.districts.find((item) => item.id === homeDistrictId)
    : undefined;
  const homeGovernorate = homeDistrict
    ? locations.governorates.find((item) => item.id === homeDistrict.governorateId)
    : undefined;
  const districtsFor = (governorate: string) => {
    const match = locations.governorates.find((item) => item.name === governorate);
    return match ? locations.districts.filter((d) => d.governorateId === match.id) : [];
  };

  const [form, setForm] = useState({
    title: initial?.title ?? "",
    author: initial?.author ?? "",
    isbn: initial?.isbn ?? "",
    language: (initial?.language ?? "English") as BookLanguage,
    genre: initial?.genre ?? "",
    description: initial?.description ?? "",
    condition: (initial?.condition ?? "Good") as Condition,
    listingType: (initial?.listingType ?? "For Sale") as ListingType,
    price: initial?.priceAsEntered ?? "",
    quantity: String(initial?.quantity ?? 1),
    governorate: initial?.governorate ?? homeGovernorate?.name ?? governorateNames[0] ?? "",
    // Default to the first real district of the default governorate, so publishing works
    // without touching the district picker.
    district:
      initial?.district ??
      homeDistrict?.name ??
      (governorateNames[0]
        ? (locations.districts.find(
            (d) =>
              d.governorateId ===
              locations.governorates.find((g) => g.name === governorateNames[0])?.id,
          )?.name ?? "")
        : ""),
    publisher: initial?.publisher ?? "",
    edition: initial?.edition ?? "",
    pageCount: initial?.pageCount ? String(initial.pageCount) : "",
    coverUrl: initial?.coverUrl ?? "",
  });
  const [photos, setPhotos] = useState<Photo[]>(() =>
    (initial?.photos ?? []).map((photo) => ({
      id: photo.id,
      previewUrl: photo.url,
      progress: 100,
      status: "done" as const,
      remoteId: photo.id,
    })),
  );
  // Every refusal the seller has to act on: per-field messages, and sentences with no field of
  // their own. Both are listed in one summary at the top of the form.
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formLevel, setFormLevel] = useState<string[]>([]);
  // Photos that were already in the listing when it was saved: the listing exists either way.
  const [photoFailures, setPhotoFailures] = useState<string[]>([]);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [published, setPublished] = useState<"draft" | "live" | "saved" | null>(null);
  // The listing this save created or updated, so the confirmation can link straight to it.
  const [savedListingId, setSavedListingId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  // one shake per refused submit, on the form itself
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  const [scanOpen, setScanOpen] = useState(false);
  const [reach, setReach] = useState({
    whatsapp: contact?.whatsapp ?? "",
    facebook: contact?.facebook ?? "",
  });
  const [lookup, setLookup] = useState<LookupState>({ status: "idle" });
  const [scanned, setScanned] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // A draft kept in this browser. The about page promises that drafts save as you go, and a
  // refresh used to throw away every field: a new listing only existed once Publish or Save Draft
  // was pressed. Editing an existing listing is left alone, because that one already has a row.
  const draftKey = existing ? null : "azb-sell-draft";
  const draftRestored = useRef(false);
  const [restoredDraft, setRestoredDraft] = useState(false);

  useEffect(() => {
    if (!draftKey || draftRestored.current) return;
    draftRestored.current = true;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as Record<string, unknown>;
      // After hydration, never during it: the server has no storage to read, so restoring in the
      // first render would be a hydration mismatch on every field.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((current) => {
        const next = { ...current };
        const text = (key: keyof typeof next) => {
          const value = saved[key as string];
          if (typeof value === "string") (next as Record<string, unknown>)[key as string] = value;
        };
        (["title", "author", "isbn", "description", "price", "quantity", "publisher", "edition",
          "pageCount", "coverUrl"] as const).forEach(text);

        // A stored choice that is no longer in the list it came from would leave a picker blank.
        const condition = saved.condition;
        if (condition === "New" || condition === "Like New" || condition === "Good" ||
            condition === "Acceptable") next.condition = condition;
        const listingType = saved.listingType;
        if (listingType === "For Sale" || listingType === "Exchange" ||
            listingType === "Sale or Exchange") next.listingType = listingType;
        const language = saved.language;
        if (language === "Arabic" || language === "English" || language === "French" ||
            language === "German") next.language = language;
        if (typeof saved.genre === "string" && genres.some((g) => g.nameEn === saved.genre)) {
          next.genre = saved.genre;
        }
        if (typeof saved.governorate === "string" && governorateNames.includes(saved.governorate)) {
          next.governorate = saved.governorate;
        }
        if (typeof saved.district === "string" &&
            districtsFor(next.governorate).some((d) => d.name === saved.district)) {
          next.district = saved.district;
        }
        return next;
      });
      setRestoredDraft(true);
    } catch {
      // A draft this browser cannot read is not worth a broken page.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || published) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(draftKey, JSON.stringify(form));
      } catch {
        // Storage full or turned off: the form still works, it just is not kept.
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, form, published]);

  const districts = districtsFor(form.governorate);
  const exchangeOnly = form.listingType === "Exchange";
  // The summary at the top of the form, in the order the fields appear on the page.
  const issues = orderIssues(errors);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Looks the ISBN up and fills what the source actually knows. Nothing is invented: a miss says so
   * and leaves the fields for the seller to type.
   */
  async function lookupIsbn(raw: string) {
    // A 10-digit ISBN is a valid ISBN; the API stores 13 digits, so it is converted before either
    // the lookup or the form sees it.
    const isbn = isbn13From(raw);
    if (!isbn) {
      setLookup({ status: "missing", message: tr("sell.isbnInvalid") });
      return;
    }

    setLookup({ status: "loading", message: tr("sell.isbnLookingUp") });
    try {
      const response = await fetch(`/isbn/${isbn}`);
      const body = (await response.json()) as {
        title?: string | null;
        author?: string | null;
        publisher?: string | null;
        language?: string | null;
        pageCount?: number | null;
        coverUrl?: string | null;
        categories?: string[];
        source?: string;
        error?: string;
        unavailable?: boolean;
      };

      // A lookup that could not reach the book service is a handled answer, not a broken request:
      // the seller types the details, which is what the message says.
      if (body.unavailable) {
        // The route's own text is English; the page speaks for itself.
        setLookup({
          status: "error",
          message: locale === "ar" ? tr("sell.isbnNoAnswer") : (body.error ?? tr("sell.isbnNoAnswer")),
        });
        return;
      }

      if (!response.ok) {
        setLookup({
          status: "missing",
          message:
            locale === "ar"
              ? tr("sell.isbnNotFound")
              : (body.error ?? tr("sell.isbnNotFound")),
        });
        return;
      }

      setForm((current) => ({
        ...current,
        isbn,
        title: body.title ?? current.title,
        author: body.author ?? current.author,
        publisher: body.publisher ?? current.publisher,
        language: languageName(body.language) ?? current.language,
        // The page count is the one field a seller never has to hand, and the one the lookup
        // usually knows. A count the seller already typed is left alone.
        pageCount:
          current.pageCount.trim() || !body.pageCount ? current.pageCount : String(body.pageCount),
        genre: genreFromSubjects(body.categories) ?? current.genre,
        coverUrl: body.coverUrl ?? current.coverUrl,
      }));
      setScanned(true);
      setErrors((current) => ({ ...current, title: "" }));
      setLookup({
        status: "found",
        message: `Filled from ${body.source === "google-books" ? "Google Books" : "Open Library"}. Check the details, then add your price and condition.`,
      });
    } catch {
      setLookup({
        status: "error",
        message: tr("sell.isbnNoAnswer"),
      });
    }
  }

  /**
   * What the seller picked from the lookup. Only the bibliographic fields are filled: their price,
   * their condition, their photos and their own words stay exactly as they typed them. A description
   * they have already written is never replaced by a publisher's blurb.
   */
  function applyCandidate(candidate: BookCandidate) {
    setForm((current) => ({
      ...current,
      title: candidate.title || current.title,
      author: candidate.author ?? current.author,
      publisher: candidate.publisher ?? current.publisher,
      isbn: candidate.isbn ?? current.isbn,
      pageCount: candidate.pageCount ? String(candidate.pageCount) : current.pageCount,
      coverUrl: candidate.coverUrl ?? current.coverUrl,
      description: current.description.trim() ? current.description : candidate.description ?? "",
    }));
    setErrors((current) => ({ ...current, title: "" }));
  }

  function addPhotos(files: FileList | null) {
    if (!files) return;
    const next: Photo[] = Array.from(files).map((file) => ({
      id: `${file.name}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      progress: 0,
      status: "pending",
    }));
    setPhotos((current) => [...current, ...next].slice(0, MAX_PHOTOS));
  }

  /**
   * Removing a photo that is already on the listing deletes it there, so the page and the listing
   * agree. A photo that was only picked in this tab is just dropped.
   */
  async function removePhoto(photo: Photo) {
    if (photo.remoteId && existing) {
      try {
        await apiMutate(`/api/listings/${existing.id}/photos/${photo.remoteId}`, "DELETE");
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : tr("sell.photoNotRemoved");
        setPhotos((current) =>
          current.map((item) => (item.id === photo.id ? { ...item, error: message } : item)),
        );
        return;
      }
    }
    setPhotos((current) => current.filter((item) => item.id !== photo.id));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setPhotos(next);
  }

  /**
   * The contact fields are optional now: a buyer can always message a seller on the site, so a seller
   * without WhatsApp or Facebook can still be reached. Only the shape of a value that was typed is
   * checked, because a wa.me link built from a malformed number opens nothing.
   */
  function contactErrors(): FieldErrors {
    const next: FieldErrors = {};
    if (reach.whatsapp.trim() && !whatsAppHref(reach.whatsapp))
      next.whatsapp = tr("sell.whatsappExample");
    if (reach.facebook.trim() && !facebookHref(reach.facebook))
      next.facebook = tr("sell.facebookNote");
    return next;
  }

  function focusField(field: FieldKey) {
    const element = document.getElementById(FIELD_IDS[field]);
    if (!element) return;
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    element.focus({ preventScroll: true });
  }

  /**
   * Shows every refusal at once, then moves the seller to the first one. A message under a field
   * three screens down is not a message: the summary says what is missing and the page goes there.
   */
  function showErrors(fields: FieldErrors, formMessages: string[] = []) {
    setErrors(fields);
    setFormLevel(formMessages);
    shake();
    const first = firstInvalidField(fields);
    window.requestAnimationFrame(() => {
      if (first) focusField(first);
      else summaryRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  function clearField(field: FieldKey) {
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  /**
   * "draft" posts a new draft, "publish" posts a new live listing, and "save" patches the listing
   * that was loaded. An existing draft can be published from here too: the patch is applied first,
   * then the status change, so a rejected field never leaves the listing live.
   */
  async function save(action: "draft" | "publish" | "save") {
    const mode = action === "publish" || (action === "save" && initial?.status !== "Draft") ? "active" : "draft";
    const found: FieldErrors = validateListing(
      {
        title: form.title,
        author: form.author,
        isbn: form.isbn,
        publisher: form.publisher,
        edition: form.edition,
        pageCount: form.pageCount,
        quantity: form.quantity,
        description: form.description,
        price: form.price,
        listingType: form.listingType,
        governorate: form.governorate,
        district: form.district,
      },
      { exchangeOnly, mode },
    );
    if (mode === "active") Object.assign(found, contactErrors());
    if (Object.keys(found).length > 0) {
      showErrors(found);
      return;
    }

    const genreId = genres.find((item) => item.nameEn === form.genre)?.id ?? 0;
    if (!genreId) {
      showErrors({ genre: locale === "ar" ? "اختر التصنيف." : "Choose a genre." });
      return;
    }
    const governorate = locations.governorates.find((item) => item.name === form.governorate);
    const district = districts.find((item) => item.name === form.district);

    if (!governorate || !district) {
      showErrors({ district: tr("sell.chooseLocation") });
      return;
    }

    const payload = {
      title: form.title.trim(),
      authorText: form.author.trim() || null,
      isbn13: isbn13From(form.isbn),
      language: LANGUAGE_IDS[form.language] ?? "ar",
      genreId,
      governorateId: governorate.id,
      districtId: district.id,
      listingType: TYPE_IDS[form.listingType] ?? "SALE",
      condition: CONDITION_IDS[form.condition] ?? "GOOD",
      description: form.description.trim() || null,
      publisher: form.publisher.trim() || null,
      edition: form.edition.trim() || null,
      pageCount: Number(form.pageCount) || null,
      coverUrl: form.coverUrl.trim() || null,
      priceEgp: exchangeOnly ? null : Number(form.price) || null,
      quantity: Number(form.quantity) || 1,
      sourceMethod: scanned ? "ISBN_SCAN" : "PHOTO_MANUAL",
      // The listing keeps its own channels. The account PATCH below is only the default a new
      // listing starts from, so a second book cannot change the number on the first.
      whatsappNumber: reach.whatsapp.trim(),
      facebookUrl: reach.facebook.trim(),
    };

    setPublishing(true);
    setErrors({});
    setFormLevel([]);
    setPhotoFailures([]);
    try {
      // The contact channels are saved on the account before the listing goes live. An empty string
      // clears a channel; an omitted field would leave it.
      if (action !== "draft") {
        await apiMutate("/api/users/me", "PATCH", {
          whatsappNumber: reach.whatsapp.trim(),
          facebookUrl: reach.facebook.trim(),
        });
      }

      let listingId = existing?.id;
      const isNew = !existing;
      if (existing) {
        await apiMutate(`/api/listings/${existing.id}`, "PATCH", payload);
      } else {
        const created = await apiMutate<{ listing: { id: string } }>("/api/listings", "POST", payload);
        listingId = created.listing.id;
      }

      // The photos go up once the listing has an id: the upload URL is signed for that listing, and
      // the API records each photo against it. A photo that fails is reported, never dropped.
      const failures: string[] = [];
      if (listingId) {
        for (const [index, photo] of photos.entries()) {
          if (photo.status === "done" || !photo.file) continue;
          setPhotos((current) =>
            current.map((item) =>
              item.id === photo.id ? { ...item, status: "uploading", error: undefined } : item,
            ),
          );
          try {
            await uploadListingPhoto(
              listingId,
              photo.file,
              index + 1,
              (percent) =>
                setPhotos((current) =>
                  current.map((item) =>
                    item.id === photo.id ? { ...item, progress: percent } : item,
                  ),
                ),
            );
            setPhotos((current) =>
              current.map((item) =>
                item.id === photo.id ? { ...item, status: "done", progress: 100 } : item,
              ),
            );
          } catch (cause) {
            // The upload helper speaks English, because it is also used where no page is; on an
            // Arabic page the status it carries is turned back into the deck's sentence here.
            const status = (cause as { status?: unknown })?.status;
            const arabic =
              locale === "ar" && typeof status === "number"
                ? PHOTO_ERROR_KEYS[status] ?? (status >= 400 ? "photo.errFallback" : undefined)
                : undefined;
            const message = arabic
              ? tr(arabic)
              : cause instanceof Error
                ? cause.message
                : tr("sell.photoNotUploaded");
            failures.push(`${photo.file?.name ?? "Photo"}: ${message}`);
            setPhotos((current) =>
              current.map((item) =>
                item.id === photo.id ? { ...item, status: "failed", error: message } : item,
              ),
            );
          }
        }
      }

      // A listing is born a draft, so publishing is its own step: the fields are saved and the
      // photos are up first, then the status moves and the API re-checks what a live listing needs.
      const publishingNow = action === "publish" && listingId && (isNew || existing?.status === "Draft");
      if (publishingNow) {
        await apiMutate(`/api/listings/${listingId}/status`, "POST", { status: "ACTIVE" });
      }

      if (draftKey) {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          // Nothing to clear if storage is unavailable.
        }
      }
      setPhotoFailures(failures);
      setSavedListingId(listingId ?? null);
      setPublished(action === "save" ? "saved" : action === "draft" ? "draft" : "live");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError) {
        // The ceiling's refusal is written by the API in English. On an Arabic page it is turned
        // back into the deck's sentence, with this account's own numbers, instead of showing
        // English in a red box.
        if (locale === "ar" && limits && limits.cap !== null && cause.message.includes("books published")) {
          showErrors({}, [fill(tr("sell.limitRefusal"), limits.published, limits.cap)]);
        } else {
          const mapped = mapApiFieldErrors(cause.fieldErrors, cause.message);
          showErrors(mapped.fieldErrors, mapped.formLevel);
        }
      } else {
        showErrors({}, [tr("sell.notSaved")]);
      }
    } finally {
      setPublishing(false);
    }
  }

  if (published) {
    return (
      <div className="rounded-none bg-white p-8 text-center border border-rule">
        <span className="mx-auto flex size-12 items-center justify-center rounded-none bg-sage/15 text-sage-ink">
          <span className="success-check" data-state="in">
            <CheckIcon size={22} />
          </span>
        </span>
        <h2 className="mt-3 text-[20px] font-bold text-charcoal">
          {published === "saved"
            ? tr("sell.changesSaved")
            : published === "live"
              ? tr("sell.published")
              : "Draft saved"}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-taupe">
          {published === "saved"
            ? "The listing on Browse is the one you just edited."
            : published === "live"
              ? "Your book is on Browse now. Buyers contact you directly on WhatsApp, and your price stays exactly as you entered it."
              : tr("sell.draftNote")}
        </p>

        {photoFailures.length > 0 && (
          <div role="alert" className="mx-auto mt-4 max-w-md border border-coral/50 bg-coral/8 px-4 py-3 text-left">
            <p className="text-[12.5px] font-semibold text-coral">
              {photoFailures.length === 1
                ? tr("sell.photoMissing")
                : locale === "ar"
                  ? photoFailures.length === 2
                    ? "لم تُضف صورتان إلى العرض."
                    : photoFailures.length <= 10
                      ? `لم تُضف ${photoFailures.length} صور إلى العرض.`
                      : `لم تُضف ${photoFailures.length} صورة إلى العرض.`
                  : `${photoFailures.length} photos were not added to the listing.`}
            </p>
            <ul className="mt-1.5 space-y-1">
              {photoFailures.map((failure) => (
                <li key={failure} className="text-[12px] leading-relaxed text-coral">
                  {failure}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] leading-relaxed text-taupe">{tr("sell.savedPhotosAgain")}</p>
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {savedListingId && (
            <Link
              href={`/books/${savedListingId}`}
              className={cx(pillBase, pillSize.md, pill.accent)}
            >{tr("sell.viewListing")}</Link>
          )}
          <Link
            href="/dashboard"
            className={cx(pillBase, pillSize.md, pill.lavender)}
          >{tr("sell.goDashboard")}</Link>
          <button
            type="button"
            onClick={() => {
              setPublished(null);
              setSavedListingId(null);
              setPhotos([]);
              setPhotoFailures([]);
              setForm({ ...form, title: "", author: "", isbn: "", description: "", price: "" });
            }}
            className={cx(pillBase, pillSize.md, pill.oatmeal)}
          >{tr("sell.listAnother")}</button>
        </div>
      </div>
    );
  }

  return (
    <>
      {limits && limits.cap !== null ? (
        <p className="mb-4 border border-rule-2 bg-cream-2 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-brown-2">
          {fill(
            limits.remaining === 0 ? tr("sell.limitFull") : tr("sell.limitLine"),
            limits.published,
            limits.cap,
          )}
        </p>
      ) : null}
    <form
      ref={formRef}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save(existing ? (existing.status === "Draft" ? "publish" : "save") : "publish");
      }}
      className="space-y-4"
      noValidate
    >
      {(issues.length > 0 || formLevel.length > 0) && (
        <div
          ref={summaryRef}
          role="alert"
          aria-live="assertive"
          className="border border-coral bg-coral/8 px-4 py-3 sm:px-5 sm:py-4"
        >
          <p className="text-[13px] font-semibold text-coral">
            {issues.length + formLevel.length === 1
              ? tr("sell.needFix")
              : `${issues.length + formLevel.length} things need fixing before this listing can be published.`}
          </p>
          {issues.length > 0 && (
            <ul className="mt-2 space-y-1">
              {issues.map((issue: Issue) => (
                <li key={issue.field} className="text-[12.5px] leading-relaxed text-coral">
                  <button
                    type="button"
                    onClick={() => focusField(issue.field)}
                    className="text-left underline decoration-coral/50 underline-offset-2 hover:decoration-coral"
                  >
                    {issue.label}: {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {formLevel.length > 0 && (
            <ul className="mt-2 space-y-1">
              {formLevel.map((message) => (
                <li key={message} className="text-[12.5px] leading-relaxed text-coral">
                  {message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("sell.bookInfo")}</h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="sell-title" label={tr("sell.title")} error={errors.title}>
            <input
              id="sell-title"
              name="title"
              value={form.title}
              onChange={(event) => {
                set("title", event.target.value);
                clearField("title");
              }}
              aria-invalid={Boolean(errors.title)}
              className={field}
              placeholder={locale === "ar" ? "الحرافيش" : "The Alchemist"}
            />
          </Field>
          <Field id="sell-author" label={tr("sell.author")} error={errors.author}>
            <input
              id="sell-author"
              name="author"
              value={form.author}
              onChange={(event) => {
                set("author", event.target.value);
                clearField("author");
              }}
              aria-invalid={Boolean(errors.author)}
              className={field}
              placeholder={locale === "ar" ? "نجيب محفوظ" : "Paulo Coelho"}
            />
          </Field>
          <div className="sm:col-span-2">
            <label htmlFor="sell-isbn" className={label}>
              ISBN <span className="font-normal tracking-normal normal-case text-muted">{tr("sell.optional")}</span>
            </label>
            {/* Stacked on a phone: side by side, the two buttons left the field about thirty pixels
                wide and the barcode button sat on top of it. */}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="sell-isbn"
                name="isbn"
                inputMode="numeric"
                value={form.isbn}
                onChange={(event) => {
                  set("isbn", event.target.value);
                  clearField("isbn");
                }}
                aria-invalid={Boolean(errors.isbn)}
                aria-describedby={errors.isbn ? "sell-isbn-error" : undefined}
                className={cx(field, "tabular-nums")}
                placeholder="9780062315007"
              />
              <button
                type="button"
                onClick={() => setScanOpen(true)}
                className={cx(pillBase, pillSize.md, pill.lavender, "w-full shrink-0 justify-center sm:w-auto")}
              >
                <ScanIcon size={16} />
                {tr("sell.scanBarcode")}
              </button>
              <button
                type="button"
                onClick={() => void lookupIsbn(form.isbn)}
                disabled={lookup.status === "loading" || form.isbn.trim().length < 10}
                className={cx(pillBase, pillSize.md, pill.oatmeal, "w-full shrink-0 justify-center sm:w-auto")}
              >
                {lookup.status === "loading" ? tr("sell.lookingUp") : tr("sell.lookup")}
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] text-muted">{tr("sell.isbnStep")}</p>
            {errors.isbn && (
              <p id="sell-isbn-error" role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.isbn}
              </p>
            )}
            {lookup.message && (
              <p
                role="status"
                className={cx(
                  "mt-2 border px-3 py-2 text-[12.5px] leading-relaxed",
                  lookup.status === "found"
                    ? "border-sage/40 bg-sage/10 text-[#3f6b46]"
                    : "border-coral/40 bg-coral/8 text-coral",
                )}
              >
                {lookup.message}
              </p>
            )}
          </div>

          <Field id="sell-publisher" label={tr("sell.publisher")} error={errors.publisher}>
            <input
              id="sell-publisher"
              name="publisher"
              value={form.publisher}
              onChange={(event) => {
                set("publisher", event.target.value);
                clearField("publisher");
              }}
              aria-invalid={Boolean(errors.publisher)}
              className={field}
              placeholder={locale === "ar" ? "دار الشروق" : "HarperOne"}
            />
          </Field>
          <Field id="sell-edition" label={tr("sell.edition")} error={errors.edition}>
            <input
              id="sell-edition"
              name="edition"
              value={form.edition}
              onChange={(event) => {
                set("edition", event.target.value);
                clearField("edition");
              }}
              aria-invalid={Boolean(errors.edition)}
              className={field}
              placeholder={locale === "ar" ? "الطبعة الثانية، 2019" : "2nd edition, 2019"}
            />
          </Field>
          <Field id="sell-pages" label={tr("sell.pages")} error={errors.pageCount}>
            <input
              id="sell-pages"
              name="pageCount"
              inputMode="numeric"
              value={form.pageCount}
              onChange={(event) => {
                set("pageCount", event.target.value.replace(/[^0-9]/g, ""));
                clearField("pageCount");
              }}
              aria-invalid={Boolean(errors.pageCount)}
              className={cx(field, "tabular-nums")}
              placeholder="208"
            />
          </Field>
          <Field id="sell-language" label={tr("sell.language")}>
            <select
              id="sell-language"
              name="language"
              value={form.language}
              onChange={(event) =>
                set("language", event.target.value as BookLanguage)
              }
              className={field}
            >
              {LANGUAGES.map((language) => (
                <option key={language} value={language}>
                  {tr(`lang.${language}` as StringId)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-genre" label={tr("browse.genre")}>
            <select
              id="sell-genre"
              name="genre"
              value={form.genre}
              onChange={(event) => set("genre", event.target.value as Genre)}
              className={field}
            >
              <option value="">
                {locale === "ar" ? "اختر التصنيف…" : "Choose a genre…"}
              </option>
              {genres.map((genre) => (
                <option key={genre.id} value={genre.nameEn}>
                  {locale === "ar" && genre.nameAr ? genre.nameAr : genre.nameEn}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-quantity" label={tr("sell.copies")} error={errors.quantity}>
            <input
              id="sell-quantity"
              name="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              value={form.quantity}
              onChange={(event) => {
                set("quantity", event.target.value);
                clearField("quantity");
              }}
              aria-invalid={Boolean(errors.quantity)}
              className={cx(field, "tabular-nums")}
            />
          </Field>
        </div>

        <div className="mt-4">
          <BookLookup onPick={applyCandidate} />
        </div>

        <div className="mt-4">
          <Field id="sell-description" label={tr("sell.description")} error={errors.description}>
            <p className="t-meta mb-2 text-muted">{tr("sell.detailNudge")}</p>
            <textarea
              id="sell-description"
              name="description"
              rows={4}
              value={form.description}
              onChange={(event) => {
                set("description", event.target.value);
                clearField("description");
              }}
              aria-invalid={Boolean(errors.description)}
              className={field}
              placeholder={tr("sell.descriptionHint")}
            />
          </Field>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("sell.condition")}</h2>
        <div id="sell-condition" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
          {CONDITIONS.map((condition) => (
            <button
              key={condition}
              type="button"
              aria-pressed={form.condition === condition}
              onClick={() => set("condition", condition)}
              className={cx(
                "h-10 rounded-none px-4 text-[13.5px] font-semibold transition-colors duration-[140ms] ease-out",
                form.condition === condition
                  ? "bg-lavender text-white"
                  : "bg-oatmeal text-charcoal hover:bg-sand",
              )}
            >
              {tr(`cond.${condition}` as StringId)}
            </button>
          ))}
        </div>

        <h2 className={cx(sectionTitle, "mt-6 text-[20px]")}>{tr("sell.listingType")}</h2>
        <div id="sell-listing-type" tabIndex={-1} className="mt-3 flex flex-wrap gap-2 outline-none">
          {LISTING_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={form.listingType === type}
              onClick={() => set("listingType", type)}
              className={cx(
                "h-10 rounded-none px-4 text-[13.5px] font-semibold transition-colors duration-[140ms] ease-out",
                form.listingType === type
                  ? "bg-lavender text-white"
                  : "bg-oatmeal text-charcoal hover:bg-sand",
              )}
            >
              {tr(`type.${type}` as StringId)}
            </button>
          ))}
        </div>

        <div className="mt-5 max-w-xs">
          <label htmlFor="sell-price" className={label}>
            {tr("sell.price")} {exchangeOnly ? tr("sell.priceExchangeOnly") : ""}
          </label>
          <input
            id="sell-price"
            name="price"
            type="number"
            inputMode="numeric"
            min={1}
            disabled={exchangeOnly}
            value={form.price}
            onChange={(event) => {
              set("price", event.target.value);
              clearField("price");
            }}
            aria-invalid={Boolean(errors.price)}
            className={cx(field, "tabular-nums disabled:opacity-50")}
            placeholder="120"
          />
          {errors.price && (
            <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
              {errors.price}
            </p>
          )}
          <p className="mt-1.5 text-[12px] leading-relaxed text-taupe">{tr("sell.priceNote")}</p>
        </div>

        <p className="mt-4 flex items-start gap-2 rounded-none bg-sage/12 px-4 py-3 text-[12.5px] leading-relaxed text-[#3f6b46]">
          <CheckIcon size={15} className="mt-0.5 shrink-0" />{tr("sell.freeNote")}</p>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("sell.reachHeading")}</h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-taupe">{tr("sell.reachNote")}</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sell-whatsapp" className={label}>{locale === "ar" ? "رقم واتساب " : "WhatsApp number "}<span className="font-normal tracking-normal normal-case text-muted">{locale === "ar" ? tr("sell.optional") : "(optional)"}</span>
            </label>
            <input
              id="sell-whatsapp"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              value={reach.whatsapp}
              onChange={(event) => {
                setReach({ ...reach, whatsapp: event.target.value });
                clearField("whatsapp");
              }}
              aria-invalid={Boolean(errors.whatsapp)}
              className={cx(field, "tabular-nums")}
              placeholder="+20 100 123 4567"
            />
            {errors.whatsapp && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.whatsapp}
              </p>
            )}
            {whatsAppHref(reach.whatsapp) && !errors.whatsapp && (
              <p className="mt-1.5 text-[11.5px] text-muted">{tr("sell.whatsappNote")}</p>
            )}
          </div>
          <div>
            <label htmlFor="sell-facebook" className={label}>{locale === "ar" ? "صفحة Facebook " : "Facebook profile "}<span className="font-normal tracking-normal normal-case text-muted">{locale === "ar" ? tr("sell.optional") : "(optional)"}</span>
            </label>
            <input
              id="sell-facebook"
              name="facebook"
              value={reach.facebook}
              onChange={(event) => {
                setReach({ ...reach, facebook: event.target.value });
                clearField("facebook");
              }}
              aria-invalid={Boolean(errors.facebook)}
              className={field}
              placeholder="facebook.com/your.name"
            />
            {errors.facebook && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
                {errors.facebook}
              </p>
            )}
            {facebookHref(reach.facebook) && !errors.facebook && (
              <p className="mt-1.5 text-[11.5px] text-muted">
                Saved as {facebookHref(reach.facebook)}.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("sell.location")}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="sell-governorate" label={tr("sell.governorate")}>
            <select
              id="sell-governorate"
              name="governorate"
              value={form.governorate}
              onChange={(event) => {
                set("governorate", event.target.value);
                set("district", districtsFor(event.target.value)[0]?.name ?? "");
              }}
              className={field}
            >
              {locations.governorates.map((g) => (
                <option key={g.name} value={g.name}>
                  {locale === "ar" && g.nameAr ? g.nameAr : g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-district" label={tr("sell.district")}>
            <select
              id="sell-district"
              name="district"
              value={form.district}
              onChange={(event) => set("district", event.target.value)}
              className={field}
            >
              {districts.map((d) => (
                <option key={d.id} value={d.name}>
                  {locale === "ar" && d.nameAr ? d.nameAr : d.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("sell.photosHeading")}</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">{tr("sell.photosNote")}</p>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-4 flex w-full flex-col items-center gap-2 rounded-none bg-oatmeal px-4 py-7 text-charcoal transition-colors duration-[140ms] ease-out hover:bg-sand"
        >
          <UploadIcon size={20} className="text-brown" />
          <span className="text-[13.5px] font-semibold">{tr("sell.addPhotos")}</span>
          <span className="text-[12px] text-taupe">
            {tr("sell.photosFormats").replace("{n}", String(MAX_PHOTOS))}
          </span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label={tr("sell.addPhotos")}
          onChange={(event) => {
            addPhotos(event.target.files);
            // Let the same file be picked again after it was removed.
            event.target.value = "";
          }}
        />
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
          {locale === "ar"
            ? tr("sell.photoUploadNote")
            : "The photos are uploaded when you press Publish or Save Draft, and they show on the listing as soon as it is saved."}
        </p>

        {photos.length > 0 && (
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <li key={photo.id} className="rounded-none bg-ivory p-2">
                <div className="relative overflow-hidden rounded-none bg-oatmeal">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.previewUrl}
                    alt={photo.file?.name ?? "Listing photo"}
                    width={320}
                    height={240}
                    className="h-24 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => void removePhoto(photo)}
                    aria-label={
                      locale === "ar"
                        ? tr("sell.removePhoto")
                        : `Remove ${photo.file?.name ?? "this photo"}`
                    }
                    className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-none bg-cream-2 text-charcoal"
                  >
                    <XIcon size={14} />
                  </button>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-none bg-oatmeal">
                  <div
                    className={cx(
                      "h-full origin-left transition-transform duration-[140ms]",
                      photo.status === "failed" ? "bg-coral" : "bg-sage",
                    )}
                    style={{ transform: `scaleX(${photo.progress / 100})` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className={cx("text-[11px] tabular-nums", photo.status === "failed" ? "text-coral" : "text-taupe")}>
                    {photo.status === "done"
                      ? locale === "ar" ? tr("sell.uploaded") : "Uploaded"
                      : photo.status === "uploading"
                        ? `${photo.progress}%`
                        : photo.status === "failed"
                          ? locale === "ar" ? tr("sell.notUploaded") : "Not uploaded"
                          : locale === "ar" ? tr("sell.ready") : "Ready"}
                  </span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => move(index, -1)}
                      aria-label={
                        locale === "ar"
                          ? tr("sell.moveEarlier")
                          : `Move ${photo.file?.name ?? "photo"} earlier`
                      }
                      className="rounded-none px-1.5 text-[12px] text-taupe hover:text-charcoal"
                    >
                      {locale === "ar" ? "→" : "←"}
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, 1)}
                      aria-label={
                        locale === "ar"
                          ? tr("sell.moveLater")
                          : `Move ${photo.file?.name ?? "photo"} later`
                      }
                      className="rounded-none px-1.5 text-[12px] text-taupe hover:text-charcoal"
                    >
                      {locale === "ar" ? "←" : "→"}
                    </button>
                  </span>
                </div>
                {photo.error && (
                  <p role="alert" className="mt-1 text-[11px] leading-relaxed text-coral">
                    {photo.error}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        <fieldset className="mt-5">
          <legend className={label}>{tr("sell.cover")}</legend>
          {form.coverUrl ? (
            <div className="flex items-center gap-3">
              <BookCover
                tone={PLATE_TONE_BY_CONDITION[form.condition]}
                title={form.title || "Book cover"}
                author={form.author}
                coverUrl={form.coverUrl}
                isbn={form.isbn}
                size="sm"
                className="w-16 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-charcoal">
                  Cover found for this ISBN
                </p>
                <p className="mt-0.5 text-[11.5px] text-taupe">{tr("sell.coverNote")}</p>
                <button
                  type="button"
                  onClick={() => set("coverUrl", "")}
                  className="mt-1 text-[11.5px] font-semibold text-coral hover:underline"
                >{tr("sell.removeCover")}</button>
              </div>
            </div>
          ) : (
            <p className="text-[12px] leading-relaxed text-taupe">
              {locale === "ar"
                ? tr("sell.noCoverNote")
                : "No cover image yet. Scan or look up the ISBN and one is fetched when the book exists; otherwise the card shows the colour below."}
            </p>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-taupe">
            {locale === "ar" ? (
              <>
                {tr("sell.plateTone").split("{condition}")[0]}
                <span className="text-charcoal">
                  {tr(`cond.${form.condition}` as StringId)}
                </span>
                {tr("sell.plateTone").split("{condition}")[1]}
              </>
            ) : (
              <>
                The plate behind the cover takes its tone from the condition you choose:{" "}
                <span className="text-charcoal">{form.condition}</span>. There is nothing else to
                pick.
              </>
            )}
          </p>
        </fieldset>
      </div>

      {restoredDraft && !existing && (
        <p className="text-[12px] leading-relaxed text-taupe">
          {locale === "ar"
            ? "أُعيدت مسودتك من هذا المتصفح. الصور لا تُحفظ: أضفها مرة أخرى إن كنت قد اخترتها."
            : "Your draft from this browser was put back. Photos are not kept: add them again if you had chosen any."}
        </p>
      )}

      <div className="flex flex-wrap gap-2.5">
        {!existing && (
          <button
            type="button"
            disabled={publishing}
            onClick={() => save("draft")}
            className={cx(pillBase, pillSize.lg, pill.oatmeal, "disabled:opacity-60")}
          >
            {tr("sell.saveDraft")}
          </button>
        )}
        <button
          type="submit"
          disabled={publishing}
          className={cx(pillBase, pillSize.lg, pill.coral, "disabled:opacity-60")}
        >
          {publishing
            ? (locale === "ar" ? tr("sell.saving") : "Saving…")
            : existing
              ? existing.status === "Draft"
                ? tr("sell.publish")
                : tr("sell.saveChanges")
              : tr("sell.publish")}
        </button>
        {existing && (
          <Link href={`/books/${existing.id}`} className={cx(pillBase, pillSize.lg, pill.oatmeal)}>
            {tr("sell.viewListing")}
          </Link>
        )}
      </div>

      <IsbnScanner
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onDetected={(isbn) => {
          setScanOpen(false);
          set("isbn", isbn);
          void lookupIsbn(isbn);
        }}
      />
    </form>
    </>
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
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
          {error}
        </p>
      )}
    </div>
  );
}
