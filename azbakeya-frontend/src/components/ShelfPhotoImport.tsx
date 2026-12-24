"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { AlertIcon, CheckIcon, PlusIcon, ScanIcon, SpinnerIcon, TrashIcon, UploadIcon } from "@/components/icons";
import { ApiError, csrfToken } from "@/lib/api";
import type { ApiGenre } from "@/lib/live";
import type { Locations } from "@/lib/live-locations";
import { cx, field, label as fieldLabel, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { hrefFor } from "@/lib/i18n/locales";
import { useLocale } from "@/lib/i18n/use-locale";

/** What the API answers for one scan. Every field is text the model produced, cleaned server-side. */
interface ShelfScanResponse {
  images: number;
  detected: number;
  returned: number;
  candidates: {
    index: number;
    title: string;
    author: string | null;
    isbn: string | null;
    confidence: number;
    note: string | null;
  }[];
  warnings: string[];
  model: string;
}

/** The shape the existing /isbn route answers with; pages arrive once the lookup carries them. */
interface IsbnBook {
  isbn: string;
  title: string | null;
  author: string | null;
  publisher: string | null;
  coverUrl: string | null;
  categories: string[];
  pageCount?: number | null;
}

interface RowProblem {
  field: string;
  message: string;
}

interface RowReport {
  line: number;
  ok: boolean;
  problems: RowProblem[];
}

interface Report {
  total: number;
  valid: number;
  invalid: number;
  rows: RowReport[];
  capacity: { cap: number | null; used: number; remaining: number; requested: number; exceeded: boolean };
  sheetProblems: string[];
}

/** One editable book in the review table. */
interface Row {
  id: string;
  title: string;
  author: string;
  isbn: string;
  publisher: string;
  pages: string;
  coverUrl: string;
  genre: string;
  condition: string;
  price: string;
  confidence: number;
  note: string | null;
  /** What the photo said, when the catalogue record replaced it. */
  readAs: string | null;
  matched: boolean;
}

const CONDITIONS = ["New", "Like New", "Good", "Acceptable"] as const;

/** The shared field surface without its full width, for the controls that sit in a row. */
const inlineField =
  "border border-rule-2 bg-cream-2 px-3 py-2 text-[13px] text-brown transition-colors duration-[140ms] ease-out placeholder:text-muted focus:border-brown focus:outline-none";

const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** Arabic in the title decides the language the sheet import would otherwise ask for. */
function languageOf(title: string): string {
  return /[\u0600-\u06FF]/.test(title) ? "ar" : "en";
}

async function csrf(): Promise<string> {
  const existing = csrfToken();
  if (existing) return existing;

  const response = await fetch("/api/auth/csrf", { credentials: "include" });
  if (!response.ok) throw new ApiError(response.status, "Could not start a secure session.");
  return ((await response.json()) as { csrfToken: string }).csrfToken;
}

/** A photo is sent once, read, and forgotten: the API keeps no copy and neither does this page. */
async function scanPhotos(files: File[]): Promise<ShelfScanResponse> {
  const form = new FormData();
  for (const file of files) form.append("photos", file, file.name);

  const response = await fetch("/api/listings/photo-scan", {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json", "X-CSRF-Token": await csrf() },
    body: form,
  });

  const text = await response.text();
  const body = text ? (JSON.parse(text) as { detail?: string; title?: string }) : null;

  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.detail ?? body?.title ?? `The photos could not be read (${response.status}).`,
    );
  }

  return body as unknown as ShelfScanResponse;
}

async function lookupIsbn(isbn: string): Promise<IsbnBook | null> {
  try {
    const response = await fetch(`/isbn/${encodeURIComponent(isbn)}`);
    if (!response.ok) return null;
    return (await response.json()) as IsbnBook;
  } catch {
    return null;
  }
}

/** A category from the catalogue ("Fiction / Short Stories") to one of the site's genres. */
function guessGenre(categories: string[], genres: ApiGenre[]): string {
  for (const category of categories) {
    const needle = category.trim().toLowerCase();
    if (needle.length < 4) continue;

    const exact = genres.find(
      (genre) => genre.nameEn.toLowerCase() === needle || genre.slug === needle,
    );
    if (exact) return exact.nameEn;

    const partial = genres.find((genre) => {
      const name = genre.nameEn.toLowerCase();
      return name.length >= 4 && (needle.includes(name) || name.includes(needle));
    });
    if (partial) return partial.nameEn;
  }

  return "";
}

/**
 * "Add from a photo": photographs of a shelf become a review table, and the seller decides what is
 * imported.
 *
 * Nothing is created by reading a photo. The API returns candidates, this page fills what it can
 * from the same ISBN lookup the sell form uses, and the seller edits, deletes and adds rows. The
 * import then goes through the ordinary bulk endpoints, so it is the same validation, the same
 * listing caps and the same one-transaction commit as a sheet: if any row fails, none are created,
 * and backing out here creates nothing at all.
 */
export function ShelfPhotoImport({
  genres,
  locations,
}: {
  genres: ApiGenre[];
  locations: Locations;
}) {
  const router = useRouter();
  const locale = useLocale();
  const [step, setStep] = useState<"photos" | "review" | "done">("photos");
  const [files, setFiles] = useState<{ file: File; url: string; id: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [detected, setDetected] = useState(0);
  const [matched, setMatched] = useState(0);
  const [progress, setProgress] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ids in state, names in the payload: the sheet importer matches on the English name, and the
  // district list has to be filtered by the governorate's id.
  const [where, setWhere] = useState({ governorateId: "", districtId: "" });
  const [bulk, setBulk] = useState({ genre: "", condition: "", price: "" });
  const [report, setReport] = useState<Report | null>(null);
  const [created, setCreated] = useState<number | null>(null);

  const districts = locations.districts.filter(
    (district) => String(district.governorateId) === where.governorateId,
  );

  function addFiles(selected: FileList | null) {
    if (!selected) return;
    setError(null);

    const next = [...files];
    for (const file of Array.from(selected)) {
      if (next.length >= MAX_PHOTOS) {
        setError(`Up to ${MAX_PHOTOS} photos at a time.`);
        break;
      }
      if (!file.type.startsWith("image/")) {
        setError(`${file.name} is not an image.`);
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        setError(`${file.name} is larger than ${MAX_PHOTO_BYTES / (1024 * 1024)} MB.`);
        continue;
      }
      next.push({ file, url: URL.createObjectURL(file), id: `${file.name}-${file.size}-${next.length}` });
    }

    setFiles(next);
  }

  function removeFile(id: string) {
    setFiles((current) => current.filter((item) => item.id !== id));
  }

  async function readShelf() {
    setError(null);
    setPending(true);
    setProgress("Reading the photos…");

    try {
      const body = await scanPhotos(files.map((item) => item.file));
      setWarnings(body.warnings);
      setDetected(body.detected);

      const built: Row[] = [];
      let found = 0;

      for (let index = 0; index < body.candidates.length; index++) {
        const candidate = body.candidates[index];
        setProgress(`Matching ${index + 1} of ${body.candidates.length}…`);

        const book = candidate.isbn ? await lookupIsbn(candidate.isbn) : null;
        if (book) found++;

        const catalogTitle = book?.title?.trim() ?? "";
        built.push({
          id: `${candidate.index}-${index}`,
          // The catalogue record wins over an OCR guess, and the guess is kept so the seller can
          // see what the photo actually said.
          title: catalogTitle.length > 0 ? catalogTitle : candidate.title,
          author: (book?.author?.trim() || candidate.author || "").trim(),
          isbn: candidate.isbn ?? "",
          publisher: book?.publisher?.trim() ?? "",
          pages: book?.pageCount ? String(book.pageCount) : "",
          coverUrl: book?.coverUrl ?? "",
          genre: book ? guessGenre(book.categories, genres) : "",
          condition: "",
          price: "",
          confidence: candidate.confidence,
          note: candidate.note,
          readAs: catalogTitle.length > 0 && catalogTitle !== candidate.title ? candidate.title : null,
          matched: Boolean(book),
        });
      }

      setMatched(found);
      setRows(built);
      setStep("review");
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 503
          ? "Photo reading is not switched on for this site yet. Add the books from a sheet for now."
          : cause instanceof ApiError && cause.status === 429
            ? "Too many scans in a short time. Wait a minute, then try again."
            : cause instanceof Error
              ? cause.message
              : "The photos could not be read.",
      );
    } finally {
      setProgress(null);
      setPending(false);
    }
  }

  function patchRow(id: string, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setReport(null);
  }

  async function refill(row: Row) {
    if (!row.isbn.trim() || row.matched) return;

    const book = await lookupIsbn(row.isbn.trim());
    if (!book) return;

    patchRow(row.id, {
      title: row.title.trim() || book.title?.trim() || row.title,
      author: row.author.trim() || book.author?.trim() || "",
      publisher: book.publisher?.trim() ?? row.publisher,
      pages: book.pageCount ? String(book.pageCount) : row.pages,
      coverUrl: book.coverUrl ?? row.coverUrl,
      genre: row.genre || guessGenre(book.categories, genres),
      matched: true,
    });
    setMatched((current) => current + 1);
  }

  function addRow() {
    setRows((current) => [
      ...current,
      {
        id: `manual-${current.length}-${Date.now()}`,
        title: "",
        author: "",
        isbn: "",
        publisher: "",
        pages: "",
        coverUrl: "",
        genre: bulk.genre,
        condition: bulk.condition,
        price: bulk.price,
        confidence: 1,
        note: null,
        readAs: null,
        matched: false,
      },
    ]);
    setReport(null);
  }

  function removeRow(id: string) {
    setRows((current) => current.filter((row) => row.id !== id));
    setReport(null);
  }

  function applyToAll() {
    setRows((current) =>
      current.map((row) => ({
        ...row,
        genre: bulk.genre || row.genre,
        condition: bulk.condition || row.condition,
        price: bulk.price || row.price,
      })),
    );
    setReport(null);
  }

  function payload() {
    // The importer matches a governorate and district by their English name, so the ids in state
    // become names here and nowhere else.
    const governorate =
      locations.governorates.find((item) => String(item.id) === where.governorateId)?.name ?? "";
    const district =
      locations.districts.find((item) => String(item.id) === where.districtId)?.name ?? "";

    return rows.map((row, index) => ({
      line: index + 1,
      title: row.title.trim(),
      author: row.author.trim(),
      publisher: row.publisher.trim(),
      condition: row.condition,
      price: row.price.trim(),
      genre: row.genre,
      isbn: row.isbn.trim(),
      copies: "1",
      coverUrl: row.coverUrl,
      governorate,
      district,
      language: languageOf(row.title),
      branch: "",
      // The bulk importer carries a page count now, so what the ISBN lookup found is imported too.
      pageCount: row.pages,
    }));
  }

  async function check() {
    setError(null);
    setPending(true);

    try {
      const response = await fetch("/api/listings/bulk/preview", {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-CSRF-Token": await csrf(),
        },
        body: JSON.stringify({ rows: payload() }),
      });

      const text = await response.text();
      const body = text ? (JSON.parse(text) as Report & { detail?: string }) : null;
      if (!response.ok) {
        throw new ApiError(response.status, body?.detail ?? `The rows could not be checked (${response.status}).`);
      }

      setReport(body as Report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The rows could not be checked.");
    } finally {
      setPending(false);
    }
  }

  async function importRows() {
    setError(null);
    setPending(true);

    try {
      const response = await fetch("/api/listings/bulk/commit", {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-CSRF-Token": await csrf(),
        },
        body: JSON.stringify({ rows: payload() }),
      });

      const text = await response.text();
      const body = text ? (JSON.parse(text) as { created?: number; detail?: string }) : null;
      if (!response.ok) {
        throw new ApiError(response.status, body?.detail ?? `The import did not run (${response.status}).`);
      }

      setCreated(body?.created ?? 0);
      setStep("done");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The import did not run.");
    } finally {
      setPending(false);
    }
  }

  function reset() {
    files.forEach((item) => URL.revokeObjectURL(item.url));
    setFiles([]);
    setRows([]);
    setWarnings([]);
    setReport(null);
    setError(null);
    setCreated(null);
    setDetected(0);
    setMatched(0);
    setStep("photos");
  }

  if (step === "done") {
    return (
      <div className="border border-rule bg-cream-2 p-8 text-center">
        <span className="mx-auto flex size-12 items-center justify-center bg-cream text-brown">
          <span className="success-check" data-state="in">
            <CheckIcon size={22} />
          </span>
        </span>
        <p className="mt-3 text-[15px] font-semibold text-brown">
          {created} {created === 1 ? "listing" : "listings"} imported
        </p>
        <p className="mt-1.5 text-[13px] text-muted">
          They are live on Browse now. The whole batch went in, or nothing did.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={hrefFor(locale, "/dashboard")} className={cx(pillBase, pillSize.md, pill.accent)}>
            My listings
          </Link>
          <button type="button" onClick={reset} className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            Add another shelf
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {step === "photos" && (
        <div className="border border-rule bg-cream-2 p-5 sm:p-6">
          <h2 className={cx(sectionTitle, "text-[20px]")}>The photos</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
            Photograph one shelf at a time, straight on, with the spines filling the frame. The
            reader picks out the books it can read and you check every row before anything is
            listed. Nothing is created from a photo.
          </p>
          <p className="mt-1.5 text-[12px] text-muted">
            Small, angled or decorated Arabic spines are often missed, and a wall of shelves reads
            worse than a single shelf.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <label className={cx(pillBase, pillSize.md, pill.outline, "cursor-pointer")}>
              <UploadIcon size={16} />
              Choose photos
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
            <label className={cx(pillBase, pillSize.md, pill.outline, "cursor-pointer")}>
              <ScanIcon size={16} />
              Use the camera
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = "";
                }}
              />
            </label>
          </div>

          {files.length > 0 && (
            <ul className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-5">
              {files.map((item) => (
                <li key={item.id} className="relative border border-rule bg-cream p-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    alt={`Shelf photo ${item.file.name}`}
                    className="h-20 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => removeFile(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="absolute right-1 top-1 flex size-6 items-center justify-center bg-cream-2 text-brown transition-colors duration-[140ms] ease-out hover:text-accent"
                  >
                    <TrashIcon size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {error && (
            <p role="alert" className="mt-3 flex items-start gap-2 border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
              <AlertIcon size={15} />
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={files.length === 0 || pending}
            onClick={() => void readShelf()}
            className={cx(pillBase, pillSize.lg, pill.accent, "mt-4 w-full")}
          >
            {pending ? <SpinnerIcon size={17} className="animate-spin" /> : <ScanIcon size={16} />}
            {pending ? (progress ?? "Reading the photos…") : "Read the shelf"}
          </button>
        </div>
      )}

      {step === "review" && (
        <>
          <div className="border border-rule bg-cream-2 p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className={cx(sectionTitle, "text-[20px]")}>
                {detected} {detected === 1 ? "book" : "books"} found
              </h2>
              <button type="button" onClick={reset} className={cx(pillBase, pillSize.sm, pill.ghost)}>
                Start over
              </button>
            </div>

            <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
              {matched} of {detected} matched a catalogue record, which fills the cover, publisher
              and ISBN. Nothing is listed yet: edit the rows, then check them.
            </p>

            {detected > rows.length && (
              <p className="mt-2 border border-rule bg-cream px-3 py-2 text-[12.5px] text-brown-2">
                {detected - rows.length} could not be turned into a row. Photograph one shelf at a
                time to catch them.
              </p>
            )}

            {warnings.length > 0 && (
              <ul className="mt-3 space-y-1">
                {warnings.map((warning) => (
                  <li key={warning} className="border border-rule bg-cream px-3 py-2 text-[12.5px] text-brown-2">
                    {warning}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={fieldLabel} htmlFor="scan-governorate">
                  Governorate
                </label>
                <select
                  id="scan-governorate"
                  className={field}
                  value={where.governorateId}
                  onChange={(event) =>
                    setWhere({ governorateId: event.target.value, districtId: "" })
                  }
                >
                  <option value="">Choose one</option>
                  {locations.governorates.map((governorate) => (
                    <option key={governorate.id} value={String(governorate.id)}>
                      {governorate.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabel} htmlFor="scan-district">
                  District
                </label>
                <select
                  id="scan-district"
                  className={field}
                  value={where.districtId}
                  disabled={!where.governorateId}
                  onChange={(event) => setWhere({ ...where, districtId: event.target.value })}
                >
                  <option value="">{where.governorateId ? "Choose one" : "Choose a governorate first"}</option>
                  {districts.map((district) => (
                    <option key={district.id} value={String(district.id)}>
                      {district.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 border-t border-rule pt-4">
              <p className={fieldLabel}>Set the same value on every row</p>
              <div className="flex flex-wrap items-end gap-2">
                <select
                  aria-label="Genre for every row"
                  className={cx(inlineField, "w-[150px]")}
                  value={bulk.genre}
                  onChange={(event) => setBulk({ ...bulk, genre: event.target.value })}
                >
                  <option value="">Genre</option>
                  {genres.map((genre) => (
                    <option key={genre.id} value={genre.nameEn}>
                      {genre.nameEn}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Condition for every row"
                  className={cx(inlineField, "w-[150px]")}
                  value={bulk.condition}
                  onChange={(event) => setBulk({ ...bulk, condition: event.target.value })}
                >
                  <option value="">Condition</option>
                  {CONDITIONS.map((condition) => (
                    <option key={condition} value={condition}>
                      {condition}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Price for every row"
                  inputMode="decimal"
                  placeholder="Price in EGP"
                  className={cx(inlineField, "w-[140px]")}
                  value={bulk.price}
                  onChange={(event) => setBulk({ ...bulk, price: event.target.value })}
                />
                <button
                  type="button"
                  onClick={applyToAll}
                  disabled={!bulk.genre && !bulk.condition && !bulk.price.trim()}
                  className={cx(pillBase, pillSize.md, pill.oatmeal)}
                >
                  Apply to all
                </button>
              </div>
            </div>
          </div>

          <div className="border border-rule bg-cream-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b border-rule">
                    {[
                      ["", "w-12"],
                      ["Title", "w-[24%]"],
                      ["Author", "w-[17%]"],
                      ["ISBN", "w-[16%]"],
                      ["Genre", "w-[15%]"],
                      ["Condition", "w-[14%]"],
                      ["Price", "w-[9%]"],
                      ["", "w-10"],
                    ].map(([head, width], index) => (
                      <th key={`${head}-${index}`} className={cx("t-label px-2 py-2 text-muted", width)}>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const rowReport = report?.rows[index];
                    return (
                      <Fragment key={row.id}>
                        <tr className="border-b border-rule align-top">
                          <td className="px-2 py-2">
                            {row.coverUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={row.coverUrl.startsWith("/") ? row.coverUrl : `/covers/remote?u=${encodeURIComponent(row.coverUrl)}`}
                                alt=""
                                className="h-14 w-10 border border-rule object-cover"
                              />
                            ) : (
                              <span className="block h-14 w-10 border border-rule-2 bg-cream" />
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={`Title, row ${index + 1}`}
                              dir="auto"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.title}
                              onChange={(event) => patchRow(row.id, { title: event.target.value })}
                            />
                            {row.readAs && (
                              <p className="mt-1 text-[11px] text-muted">Photo read: {row.readAs}</p>
                            )}
                            {row.confidence < 0.5 && (
                              <p className="mt-1 text-[11px] text-accent">Uncertain read, check the title</p>
                            )}
                            {row.note && row.confidence >= 0.5 && (
                              <p className="mt-1 text-[11px] text-muted">{row.note}</p>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={`Author, row ${index + 1}`}
                              dir="auto"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.author}
                              onChange={(event) => patchRow(row.id, { author: event.target.value })}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={`ISBN, row ${index + 1}`}
                              inputMode="numeric"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[11px] tabular-nums")}
                              value={row.isbn}
                              onChange={(event) =>
                                patchRow(row.id, { isbn: event.target.value, matched: false })
                              }
                              onBlur={() => void refill(row)}
                            />
                            {(row.publisher || row.pages) && (
                              <p className="mt-1 w-full truncate text-[11px] text-muted">
                                {row.publisher}
                                {row.pages ? `${row.publisher ? " · " : ""}${row.pages} pp` : ""}
                              </p>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <select
                              aria-label={`Genre, row ${index + 1}`}
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.genre}
                              onChange={(event) => patchRow(row.id, { genre: event.target.value })}
                            >
                              <option value="">Genre</option>
                              {genres.map((genre) => (
                                <option key={genre.id} value={genre.nameEn}>
                                  {genre.nameEn}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <select
                              aria-label={`Condition, row ${index + 1}`}
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.condition}
                              onChange={(event) => patchRow(row.id, { condition: event.target.value })}
                            >
                              <option value="">Condition</option>
                              {CONDITIONS.map((condition) => (
                                <option key={condition} value={condition}>
                                  {condition}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={`Price, row ${index + 1}`}
                              inputMode="decimal"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px] tabular-nums")}
                              value={row.price}
                              onChange={(event) => patchRow(row.id, { price: event.target.value })}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <button
                              type="button"
                              onClick={() => removeRow(row.id)}
                              aria-label={`Remove row ${index + 1}`}
                              className="flex size-8 items-center justify-center border border-transparent text-brown-2 transition-colors duration-[140ms] ease-out hover:border-rule hover:text-accent"
                            >
                              <TrashIcon size={14} />
                            </button>
                          </td>
                        </tr>
                        {rowReport && !rowReport.ok && (
                          <tr className="border-b border-rule bg-cream">
                            <td />
                            <td colSpan={7} className="px-2 pb-2">
                              <ul className="space-y-0.5">
                                {rowReport.problems.map((problem) => (
                                  <li
                                    key={`${row.id}-${problem.field}`}
                                    className="text-[12px] text-accent"
                                  >
                                    {problem.message}
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center gap-3 border-t border-rule p-3">
              <button type="button" onClick={addRow} className={cx(pillBase, pillSize.sm, pill.outline)}>
                <PlusIcon size={14} />
                Add a row
              </button>
              <p className="text-[12px] text-muted">
                {rows.length} {rows.length === 1 ? "row" : "rows"} ready to check.
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="flex items-start gap-2 border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
              <AlertIcon size={15} />
              {error}
            </p>
          )}

          {report && report.sheetProblems.length > 0 && (
            <ul className="space-y-1">
              {report.sheetProblems.map((problem) => (
                <li key={problem} className="border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
                  {problem}
                </li>
              ))}
            </ul>
          )}

          {report && report.capacity.cap !== null && (
            <p
              className={cx(
                "border px-3 py-2 text-[12.5px]",
                report.capacity.exceeded
                  ? "border-accent/40 bg-accent/8 text-accent"
                  : "border-rule bg-cream text-brown-2",
              )}
            >
              {report.capacity.exceeded
                ? `This batch needs ${report.capacity.requested} slots and your account has ${report.capacity.remaining} left of ${report.capacity.cap}.`
                : `${report.capacity.remaining} of ${report.capacity.cap} listing slots are free.`}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            {!report || report.invalid > 0 ? (
              <button
                type="button"
                disabled={pending || rows.length === 0 || !where.governorateId || !where.districtId}
                onClick={() => void check()}
                className={cx(pillBase, pillSize.lg, pill.accent)}
              >
                {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
                {pending ? "Checking…" : "Check the rows"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pending || report.valid === 0 || report.capacity.exceeded}
                onClick={() => void importRows()}
                className={cx(pillBase, pillSize.lg, pill.accent)}
              >
                {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
                {pending
                  ? "Importing…"
                  : `Import ${report.valid} ${report.valid === 1 ? "listing" : "listings"}`}
              </button>
            )}

            <p className="text-[12px] text-muted">
              {!where.governorateId || !where.districtId
                ? "Choose where these books are first."
                : report && report.invalid > 0
                  ? `Fix the ${report.invalid} ${report.invalid === 1 ? "row" : "rows"} marked above, then check again.`
                  : "Checked with the same rules as the single-listing form. The import is one transaction: every row lands, or none does."}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
