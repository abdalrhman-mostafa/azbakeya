"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState } from "react";
import { AlertIcon, CheckIcon, PlusIcon, ScanIcon, SpinnerIcon, TrashIcon, UploadIcon } from "@/components/icons";
import { ApiError, csrfToken } from "@/lib/api";
import type { ApiGenre } from "@/lib/live";
import type { Locations } from "@/lib/live-locations";
import { cx, field, label as fieldLabel, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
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

async function csrf(failure: string): Promise<string> {
  const existing = csrfToken();
  if (existing) return existing;

  const response = await fetch("/api/auth/csrf", { credentials: "include" });
  if (!response.ok) throw new ApiError(response.status, failure);
  return ((await response.json()) as { csrfToken: string }).csrfToken;
}

/** A photo is sent once, read, and forgotten: the API keeps no copy and neither does this page. */
async function scanPhotos(files: File[], sessionFailure: string): Promise<ShelfScanResponse> {
  const form = new FormData();
  for (const file of files) form.append("photos", file, file.name);

  const response = await fetch("/api/listings/photo-scan", {
    method: "POST",
    credentials: "include",
    headers: { Accept: "application/json", "X-CSRF-Token": await csrf(sessionFailure) },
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
  const tr = (id: StringId) => t(locale, id);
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
    setProgress(tr("shelf.reading"));

    try {
      const body = await scanPhotos(files.map((item) => item.file), tr("shelf.errSession"));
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
          ? tr("shelf.errOff")
          : cause instanceof ApiError && cause.status === 429
            ? tr("shelf.errRate")
            : cause instanceof Error
              ? cause.message
              : tr("shelf.errRead"),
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
          "X-CSRF-Token": await csrf(tr("shelf.errSession")),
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
      setError(cause instanceof Error ? cause.message : tr("shelf.errCheck"));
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
          "X-CSRF-Token": await csrf(tr("shelf.errSession")),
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
      setError(cause instanceof Error ? cause.message : tr("shelf.errImport"));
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
          {tr("shelf.imported").replace("{n}", String(created ?? 0))}
        </p>
        <p className="mt-1.5 text-[13px] text-muted">
          {tr("shelf.doneBody")}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={hrefFor(locale, "/dashboard")} className={cx(pillBase, pillSize.md, pill.accent)}>
            {tr("shelf.myListings")}
          </Link>
          <button type="button" onClick={reset} className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            {tr("shelf.addAnother")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {step === "photos" && (
        <div className="border border-rule bg-cream-2 p-5 sm:p-6">
          <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("shelf.photosTitle")}</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
            {tr("shelf.photosIntro")}
          </p>
          <p className="mt-1.5 text-[12px] text-muted">
            {tr("shelf.photosHint")}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <label className={cx(pillBase, pillSize.md, pill.outline, "cursor-pointer")}>
              <UploadIcon size={16} />
              {tr("shelf.choosePhotos")}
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
              {tr("shelf.useCamera")}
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
                    alt={tr("shelf.shelfPhotoAlt").replace("{name}", item.file.name)}
                    className="h-20 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => removeFile(item.id)}
                    aria-label={tr("shelf.removePhoto").replace("{name}", item.file.name)}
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
            {pending ? (progress ?? tr("shelf.reading")) : tr("shelf.readShelf")}
          </button>
        </div>
      )}

      {step === "review" && (
        <>
          <div className="border border-rule bg-cream-2 p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className={cx(sectionTitle, "text-[20px]")}>
                {tr("shelf.found").replace("{n}", String(detected))}
              </h2>
              <button type="button" onClick={reset} className={cx(pillBase, pillSize.sm, pill.ghost)}>
                {tr("shelf.startOver")}
              </button>
            </div>

            <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
              {tr("shelf.matched").replace("{matched}", String(matched)).replace("{detected}", String(detected))}
            </p>

            {detected > rows.length && (
              <p className="mt-2 border border-rule bg-cream px-3 py-2 text-[12.5px] text-brown-2">
                {tr("shelf.missed").replace("{n}", String(detected - rows.length))}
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
                  {tr("shelf.governorate")}
                </label>
                <select
                  id="scan-governorate"
                  className={field}
                  value={where.governorateId}
                  onChange={(event) =>
                    setWhere({ governorateId: event.target.value, districtId: "" })
                  }
                >
                  <option value="">{tr("shelf.chooseOne")}</option>
                  {locations.governorates.map((governorate) => (
                    <option key={governorate.id} value={String(governorate.id)}>
                      {governorate.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={fieldLabel} htmlFor="scan-district">
                  {tr("shelf.district")}
                </label>
                <select
                  id="scan-district"
                  className={field}
                  value={where.districtId}
                  disabled={!where.governorateId}
                  onChange={(event) => setWhere({ ...where, districtId: event.target.value })}
                >
                  <option value="">{where.governorateId ? tr("shelf.chooseOne") : tr("shelf.chooseGovernorateFirst")}</option>
                  {districts.map((district) => (
                    <option key={district.id} value={String(district.id)}>
                      {district.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 border-t border-rule pt-4">
              <p className={fieldLabel}>{tr("shelf.setAll")}</p>
              <div className="flex flex-wrap items-end gap-2">
                <select
                  aria-label={tr("shelf.genreAll")}
                  className={cx(inlineField, "w-[150px]")}
                  value={bulk.genre}
                  onChange={(event) => setBulk({ ...bulk, genre: event.target.value })}
                >
                  <option value="">{tr("shelf.genre")}</option>
                  {genres.map((genre) => (
                    <option key={genre.id} value={genre.nameEn}>
                      {genre.nameEn}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={tr("shelf.conditionAll")}
                  className={cx(inlineField, "w-[150px]")}
                  value={bulk.condition}
                  onChange={(event) => setBulk({ ...bulk, condition: event.target.value })}
                >
                  <option value="">{tr("shelf.condition")}</option>
                  {CONDITIONS.map((condition) => (
                    <option key={condition} value={condition}>
                      {condition}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={tr("shelf.priceAll")}
                  inputMode="decimal"
                  placeholder={tr("shelf.priceEgp")}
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
                  {tr("shelf.applyAll")}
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
                      [tr("shelf.colTitle"), "w-[24%]"],
                      [tr("shelf.colAuthor"), "w-[17%]"],
                      [tr("shelf.colIsbn"), "w-[16%]"],
                      [tr("shelf.genre"), "w-[15%]"],
                      [tr("shelf.condition"), "w-[14%]"],
                      [tr("shelf.colPrice"), "w-[9%]"],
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
                              aria-label={tr("shelf.titleRow").replace("{n}", String(index + 1))}
                              dir="auto"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.title}
                              onChange={(event) => patchRow(row.id, { title: event.target.value })}
                            />
                            {row.readAs && (
                              <p className="mt-1 text-[11px] text-muted">{tr("shelf.photoRead").replace("{text}", row.readAs ?? "")}</p>
                            )}
                            {row.confidence < 0.5 && (
                              <p className="mt-1 text-[11px] text-accent">{tr("shelf.uncertain")}</p>
                            )}
                            {row.note && row.confidence >= 0.5 && (
                              <p className="mt-1 text-[11px] text-muted">{row.note}</p>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={tr("shelf.authorRow").replace("{n}", String(index + 1))}
                              dir="auto"
                              className={cx(field, "h-10 w-full px-2 py-1 text-[13px]")}
                              value={row.author}
                              onChange={(event) => patchRow(row.id, { author: event.target.value })}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              aria-label={tr("shelf.isbnRow").replace("{n}", String(index + 1))}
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
                                {row.pages ? `${row.publisher ? " · " : ""}${tr("shelf.pages").replace("{n}", String(row.pages))}` : ""}
                              </p>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <select
                              aria-label={tr("shelf.genreRow").replace("{n}", String(index + 1))}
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
                              aria-label={tr("shelf.conditionRow").replace("{n}", String(index + 1))}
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
                              aria-label={tr("shelf.priceRow").replace("{n}", String(index + 1))}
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
                              aria-label={tr("shelf.removeRow").replace("{n}", String(index + 1))}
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
                {tr("shelf.addRow")}
              </button>
              <p className="text-[12px] text-muted">
                {tr("shelf.rowsReady").replace("{n}", String(rows.length))}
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
                ? tr("shelf.capacityExceeded").replace("{requested}", String(report.capacity.requested)).replace("{remaining}", String(report.capacity.remaining)).replace("{cap}", String(report.capacity.cap))
                : tr("shelf.capacityFree").replace("{remaining}", String(report.capacity.remaining)).replace("{cap}", String(report.capacity.cap))}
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
                {pending ? tr("shelf.checking") : tr("shelf.check")}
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
                  ? tr("shelf.importing")
                  : tr("shelf.importN").replace("{n}", String(report.valid))}
              </button>
            )}

            <p className="text-[12px] text-muted">
              {!where.governorateId || !where.districtId
                ? tr("shelf.chooseWhere")
                : report && report.invalid > 0
                  ? tr("shelf.fixRows").replace("{n}", String(report.invalid))
                  : tr("shelf.checkNote")}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
