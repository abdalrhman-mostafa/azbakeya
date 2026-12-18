"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { CheckIcon, ScanIcon, UploadIcon, XIcon } from "@/components/icons";
import { apiMutate } from "@/lib/api";
import { CONDITION_IDS, LANGUAGE_IDS, TYPE_IDS } from "@/lib/live-query";
import { facebookHref, whatsAppHref } from "@/lib/contact";
import type { ApiGenre } from "@/lib/live";
import { BookCover } from "@/components/BookCover";
import { IsbnScanner, normaliseIsbn } from "@/components/IsbnScanner";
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
  name: string;
  url: string;
  progress: number;
}

export function SellForm({
  editingId,
  locations,
  genres,
  contact,
}: {
  editingId?: string;
  locations: Locations;
  /** The whole taxonomy, from GET /api/genres. The select is built from it, not from a copy. */
  genres: ApiGenre[];
  /** What buyers currently see for this seller, so the form can show and update it. */
  contact?: { whatsapp: string | null; facebook: string | null };
}) {
  const router = useRouter();
  // Editing loads the seller's own listing from the API; publishing posts to it.
  const [existing, setExisting] = useState<BookListing | undefined>(undefined);

  const governorateNames = locations.governorates.map((item) => item.name);
  const districtsFor = (governorate: string) => {
    const match = locations.governorates.find((item) => item.name === governorate);
    return match ? locations.districts.filter((d) => d.governorateId === match.id) : [];
  };

  const [form, setForm] = useState({
    title: existing?.title ?? "",
    author: existing?.author ?? "",
    isbn: existing?.isbn ?? "",
    language: (existing?.language ?? "English") as BookLanguage,
    genre: existing?.genre ?? genres[0]?.nameEn ?? "",
    description: existing?.description ?? "",
    condition: (existing?.condition ?? "Good") as Condition,
    listingType: (existing?.listingType ?? "For Sale") as ListingType,
    price: existing?.priceAsEntered ?? "",
    quantity: String(existing?.quantity ?? 1),
    governorate: existing?.governorate ?? governorateNames[0] ?? "",
    // Default to the first real district of the default governorate, so publishing works
    // without touching the district picker.
    district:
      existing?.district ??
      (governorateNames[0]
        ? (locations.districts.find(
            (d) =>
              d.governorateId ===
              locations.governorates.find((g) => g.name === governorateNames[0])?.id,
          )?.name ?? "")
        : ""),
    publisher: existing?.publisher ?? "",
    edition: existing?.edition ?? "",
    pageCount: existing?.pageCount ? String(existing.pageCount) : "",
    coverUrl: existing?.coverUrl ?? "",
  });
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [published, setPublished] = useState<"draft" | "live" | null>(null);
  const [publishing, setPublishing] = useState(false);
  // one shake per refused submit, on the form itself
  const { ref: formRef, shake } = useShake<HTMLFormElement>();
  const [scanOpen, setScanOpen] = useState(false);
  const [reach, setReach] = useState({
    whatsapp: contact?.whatsapp ?? "",
    facebook: contact?.facebook ?? "",
  });
  const [reachError, setReachError] = useState<Record<string, string>>({});
  const [lookup, setLookup] = useState<LookupState>({ status: "idle" });
  const [scanned, setScanned] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const districts = districtsFor(form.governorate);
  const exchangeOnly = form.listingType === "Exchange";

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  /**
   * Looks the ISBN up and fills what the source actually knows. Nothing is invented: a miss says so
   * and leaves the fields for the seller to type.
   */
  async function lookupIsbn(raw: string) {
    const isbn = normaliseIsbn(raw);
    if (!isbn) {
      setLookup({ status: "missing", message: "That is not a valid ISBN. It has 13 digits." });
      return;
    }

    setLookup({ status: "loading", message: "Looking the ISBN up…" });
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
      };

      if (!response.ok) {
        setLookup({
          status: "missing",
          message:
            body.error ??
            "No book found for this ISBN. Type the title, author and publisher yourself.",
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
        message: "The book lookup did not answer. Type the details, or try the scan again.",
      });
    }
  }

  function addPhotos(files: FileList | null) {
    if (!files) return;
    const next: Photo[] = Array.from(files).map((file) => ({
      id: `${file.name}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      url: URL.createObjectURL(file),
      progress: 0,
    }));
    setPhotos((current) => [...current, ...next]);

    next.forEach((photo) => {
      let progress = 0;
      const timer = window.setInterval(() => {
        progress = Math.min(100, progress + 20);
        setPhotos((current) =>
          current.map((item) =>
            item.id === photo.id ? { ...item, progress } : item,
          ),
        );
        if (progress >= 100) window.clearInterval(timer);
      }, 90);
    });
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setPhotos(next);
  }

  function validateContact() {
    const next: Record<string, string> = {};
    if (reach.whatsapp.trim() && !whatsAppHref(reach.whatsapp))
      next.whatsapp = "Enter a number that works internationally, for example +20 100 123 4567.";
    if (reach.facebook.trim() && !facebookHref(reach.facebook))
      next.facebook = "Paste your profile link (facebook.com/your.name) or just your username.";
    if (!reach.whatsapp.trim() && !reach.facebook.trim())
      next.whatsapp = "Add a WhatsApp number or a Facebook page, or buyers cannot reach you.";
    setReachError(next);
    if (Object.keys(next).length > 0) shake();
    return Object.keys(next).length === 0;
  }

  function validate() {
    const next: Record<string, string> = {};
    if (!form.title.trim()) next.title = "Add the book title.";
    if (!form.author.trim()) next.author = "Add the author.";
    if (!exchangeOnly) {
      if (!form.price.trim()) next.price = "Set your price in EGP.";
      else if (Number(form.price) <= 0) next.price = "Use a price above zero.";
    }
    if (!form.description.trim())
      next.description = "Describe the copy so buyers know what they get.";
    if (Number(form.quantity) < 1) next.quantity = "At least one copy.";
    setErrors(next);
    if (Object.keys(next).length > 0) shake();
    return Object.keys(next).length === 0;
  }

  async function save(status: "Draft" | "Active") {
    if (status === "Active" && !validate()) return;
    if (status === "Active" && !validateContact()) return;

    const genreId = genres.find((item) => item.nameEn === form.genre)?.id ?? genres[0]?.id ?? 0;
    const governorate = locations.governorates.find((item) => item.name === form.governorate);
    const district = districts.find((item) => item.name === form.district);

    if (!governorate || !district) {
      setErrors((current) => ({ ...current, district: "Choose a governorate and district from the list." }));
      shake();
      return;
    }

    const payload = {
      title: form.title.trim(),
      authorText: form.author.trim() || null,
      isbn13: form.isbn.trim() || null,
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
      status: status === "Draft" ? "DRAFT" : "ACTIVE",
    };

    setPublishing(true);
    try {
      // The contact channels are what makes a listing reachable, so they are saved before the
      // listing goes live. An empty string clears a channel; an omitted field would leave it.
      if (status === "Active") {
        await apiMutate("/api/users/me", "PATCH", {
          whatsappNumber: reach.whatsapp.trim(),
          facebookUrl: reach.facebook.trim(),
        });
      }

      if (existing) {
        await apiMutate(`/api/listings/${existing.id}`, "PATCH", payload);
      } else {
        await apiMutate("/api/listings", "POST", payload);
      }
      setPublished(status === "Draft" ? "draft" : "live");
      router.refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "The listing was not saved.";
      setErrors((current) => ({ ...current, title: message }));
      shake();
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
          {published === "live" ? "Listing published" : "Draft saved"}
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-taupe">
          {published === "live"
            ? "Your book is on Browse now. Buyers contact you directly on WhatsApp, and your price stays exactly as you entered it."
            : "Only you can see a draft. Publish it from your dashboard when the photos are ready."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link
            href="/dashboard"
            className={cx(pillBase, pillSize.md, pill.lavender)}
          >
            Go to dashboard
          </Link>
          <button
            type="button"
            onClick={() => {
              setPublished(null);
              setPhotos([]);
              setForm({ ...form, title: "", author: "", isbn: "", description: "", price: "" });
            }}
            className={cx(pillBase, pillSize.md, pill.oatmeal)}
          >
            List another book
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        save("Active");
      }}
      className="space-y-4"
      noValidate
    >
      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Book information</h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="sell-title" label="Title" error={errors.title}>
            <input
              id="sell-title"
              name="title"
              value={form.title}
              onChange={(event) => set("title", event.target.value)}
              className={field}
              placeholder="The Alchemist"
            />
          </Field>
          <Field id="sell-author" label="Author" error={errors.author}>
            <input
              id="sell-author"
              name="author"
              value={form.author}
              onChange={(event) => set("author", event.target.value)}
              className={field}
              placeholder="Paulo Coelho"
            />
          </Field>
          <div className="sm:col-span-2">
            <label htmlFor="sell-isbn" className={label}>
              ISBN
            </label>
            <div className="flex gap-2">
              <input
                id="sell-isbn"
                name="isbn"
                inputMode="numeric"
                value={form.isbn}
                onChange={(event) => set("isbn", event.target.value)}
                className={cx(field, "tabular-nums")}
                placeholder="9780062315007"
              />
              <button
                type="button"
                onClick={() => setScanOpen(true)}
                className={cx(pillBase, pillSize.md, pill.lavender, "shrink-0")}
              >
                <ScanIcon size={16} />
                Scan barcode
              </button>
              <button
                type="button"
                onClick={() => void lookupIsbn(form.isbn)}
                disabled={lookup.status === "loading" || form.isbn.trim().length < 10}
                className={cx(pillBase, pillSize.md, pill.oatmeal, "shrink-0")}
              >
                {lookup.status === "loading" ? "Looking up…" : "Look up"}
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] text-muted">
              Scan the barcode on the back cover and the title, author, publisher, language and
              cover fill in by themselves. You only add the price and the condition.
            </p>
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

          <Field id="sell-publisher" label="Publisher">
            <input
              id="sell-publisher"
              name="publisher"
              value={form.publisher}
              onChange={(event) => set("publisher", event.target.value)}
              className={field}
              placeholder="HarperOne"
            />
          </Field>
          <Field id="sell-edition" label="Edition">
            <input
              id="sell-edition"
              name="edition"
              value={form.edition}
              onChange={(event) => set("edition", event.target.value)}
              className={field}
              placeholder="2nd edition, 2019"
            />
          </Field>
          <Field id="sell-pages" label="Pages">
            <input
              id="sell-pages"
              name="pageCount"
              inputMode="numeric"
              value={form.pageCount}
              onChange={(event) => set("pageCount", event.target.value.replace(/[^0-9]/g, ""))}
              className={cx(field, "tabular-nums")}
              placeholder="208"
            />
          </Field>
          <Field id="sell-language" label="Language">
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
                  {language}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-genre" label="Genre">
            <select
              id="sell-genre"
              name="genre"
              value={form.genre}
              onChange={(event) => set("genre", event.target.value as Genre)}
              className={field}
            >
              {genres.map((genre) => (
                <option key={genre.id} value={genre.nameEn}>
                  {genre.nameEn}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-quantity" label="Available copies" error={errors.quantity}>
            <input
              id="sell-quantity"
              name="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              value={form.quantity}
              onChange={(event) => set("quantity", event.target.value)}
              className={cx(field, "tabular-nums")}
            />
          </Field>
        </div>

        <div className="mt-4">
          <Field id="sell-description" label="Description" error={errors.description}>
            <textarea
              id="sell-description"
              name="description"
              rows={4}
              value={form.description}
              onChange={(event) => set("description", event.target.value)}
              className={field}
              placeholder="Condition details, edition, what is written inside, anything a buyer would ask."
            />
          </Field>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Condition</h2>
        <div className="mt-3 flex flex-wrap gap-2">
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
              {condition}
            </button>
          ))}
        </div>

        <h2 className={cx(sectionTitle, "mt-6 text-[20px]")}>Listing type</h2>
        <div className="mt-3 flex flex-wrap gap-2">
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
              {type}
            </button>
          ))}
        </div>

        <div className="mt-5 max-w-xs">
          <label htmlFor="sell-price" className={label}>
            Your price in EGP {exchangeOnly ? "(not needed for exchange)" : ""}
          </label>
          <input
            id="sell-price"
            name="price"
            type="number"
            inputMode="numeric"
            min={0}
            disabled={exchangeOnly}
            value={form.price}
            onChange={(event) => set("price", event.target.value)}
            className={cx(field, "tabular-nums disabled:opacity-50")}
            placeholder="120"
          />
          {errors.price && (
            <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-coral">
              {errors.price}
            </p>
          )}
          <p className="mt-1.5 text-[12px] leading-relaxed text-taupe">
            This number is what buyers see. Azbakeya never adds a fee or changes
            it.
          </p>
        </div>

        <p className="mt-4 flex items-start gap-2 rounded-none bg-sage/12 px-4 py-3 text-[12.5px] leading-relaxed text-[#3f6b46]">
          <CheckIcon size={15} className="mt-0.5 shrink-0" />
          Listing is free. There is no listing fee and no commission when the
          book sells.
        </p>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>How buyers reach you</h2>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-taupe">
          Azbakeya has no cart and no checkout: the buyer opens WhatsApp or Facebook from your
          listing. These two are saved on your account, so they appear on every book you list.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="sell-whatsapp" className={label}>
              WhatsApp number
            </label>
            <input
              id="sell-whatsapp"
              name="whatsapp"
              type="tel"
              inputMode="tel"
              value={reach.whatsapp}
              onChange={(event) => setReach({ ...reach, whatsapp: event.target.value })}
              className={cx(field, "tabular-nums")}
              placeholder="+20 100 123 4567"
            />
            {reachError.whatsapp && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-accent">
                {reachError.whatsapp}
              </p>
            )}
            {whatsAppHref(reach.whatsapp) && !reachError.whatsapp && (
              <p className="mt-1.5 text-[11.5px] text-muted">Buyers will open wa.me with this number.</p>
            )}
          </div>
          <div>
            <label htmlFor="sell-facebook" className={label}>
              Facebook profile
            </label>
            <input
              id="sell-facebook"
              name="facebook"
              value={reach.facebook}
              onChange={(event) => setReach({ ...reach, facebook: event.target.value })}
              className={field}
              placeholder="facebook.com/your.name"
            />
            {reachError.facebook && (
              <p role="alert" className="mt-1.5 text-[12.5px] font-medium text-accent">
                {reachError.facebook}
              </p>
            )}
            {facebookHref(reach.facebook) && !reachError.facebook && (
              <p className="mt-1.5 text-[11.5px] text-muted">
                Saved as {facebookHref(reach.facebook)}.
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Location</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field id="sell-governorate" label="Governorate">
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
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="sell-district" label="District">
            <select
              id="sell-district"
              name="district"
              value={form.district}
              onChange={(event) => set("district", event.target.value)}
              className={field}
            >
              {districts.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      <div className="rounded-none bg-white p-5 border border-rule sm:p-6">
        <h2 className={cx(sectionTitle, "text-[20px]")}>Photos</h2>
        <p className="mt-1.5 text-[12.5px] text-taupe">
          Front cover, spine and the page edge sell a copy faster. Drag order
          with the arrows; the first photo is the cover.
        </p>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-4 flex w-full flex-col items-center gap-2 rounded-none bg-oatmeal px-4 py-7 text-charcoal transition-colors duration-[140ms] ease-out hover:bg-sand"
        >
          <UploadIcon size={20} className="text-brown" />
          <span className="text-[13.5px] font-semibold">Add photos</span>
          <span className="text-[12px] text-taupe">JPG or PNG, up to 6</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Add listing photos"
          onChange={(event) => addPhotos(event.target.files)}
        />

        {photos.length > 0 && (
          <ul className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <li key={photo.id} className="rounded-none bg-ivory p-2">
                <div className="relative overflow-hidden rounded-none bg-oatmeal">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.url}
                    alt={photo.name}
                    width={320}
                    height={240}
                    className="h-24 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPhotos((current) =>
                        current.filter((item) => item.id !== photo.id),
                      )
                    }
                    aria-label={`Remove ${photo.name}`}
                    className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-none bg-cream-2 text-charcoal"
                  >
                    <XIcon size={14} />
                  </button>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-none bg-oatmeal">
                  <div
                    className="h-full origin-left bg-sage transition-transform duration-[140ms]"
                    style={{ transform: `scaleX(${photo.progress / 100})` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-[11px] text-taupe tabular-nums">
                    {photo.progress === 100 ? "Ready" : `${photo.progress}%`}
                  </span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => move(index, -1)}
                      aria-label={`Move ${photo.name} earlier`}
                      className="rounded-none px-1.5 text-[12px] text-taupe hover:text-charcoal"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      onClick={() => move(index, 1)}
                      aria-label={`Move ${photo.name} later`}
                      className="rounded-none px-1.5 text-[12px] text-taupe hover:text-charcoal"
                    >
                      →
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}

        <fieldset className="mt-5">
          <legend className={label}>Cover</legend>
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
                <p className="mt-0.5 text-[11.5px] text-taupe">
                  This is the image buyers see on the card.
                </p>
                <button
                  type="button"
                  onClick={() => set("coverUrl", "")}
                  className="mt-1 text-[11.5px] font-semibold text-coral hover:underline"
                >
                  Remove cover
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[12px] leading-relaxed text-taupe">
              No cover image yet. Scan or look up the ISBN and one is fetched when the book exists;
              otherwise the card shows the colour below.
            </p>
          )}
          <p className="mt-3 text-[12px] leading-relaxed text-taupe">
            The plate behind the cover takes its tone from the condition you choose:{" "}
            <span className="text-charcoal">{form.condition}</span>. There is nothing else to pick.
          </p>
        </fieldset>
      </div>

      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => save("Draft")}
          className={cx(pillBase, pillSize.lg, pill.oatmeal)}
        >
          Save Draft
        </button>
        <button
          type="submit"
          className={cx(pillBase, pillSize.lg, pill.coral)}
        >
          Publish Listing
        </button>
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
