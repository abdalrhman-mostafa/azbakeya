"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, SpinnerIcon, UploadIcon } from "@/components/icons";
import { apiMutate, ApiError, csrfToken } from "@/lib/api";
import { mapSheet, parseCsv, type SheetRow } from "@/lib/csv";
import { cx, pill, pillBase, pillSize, sectionTitle } from "@/lib/ui";
import { t, type StringId } from "@/lib/i18n/dictionary";
import { useLocale } from "@/lib/i18n/use-locale";
import { hrefFor } from "@/lib/i18n/locales";

/** The fields the ISBN lookup knows that a sheet can be missing. */
interface LookupFields {
  coverUrl?: string | null;
  publisher?: string | null;
  language?: string | null;
  pageCount?: number | null;
}

/**
 * The lookup answers in language codes; the sheet and the API take these names. An unknown code
 * leaves the cell blank, which the API reads as the sheet's default rather than as a guess.
 */
function languageCell(code: string | null | undefined): string {
  switch ((code ?? "").trim().toLowerCase()) {
    case "ar":
      return "ar";
    case "en":
      return "en";
    case "fr":
      return "fr";
    case "de":
      return "de";
    default:
      return "";
  }
}

interface RowProblem {
  field: string;
  message: string;
}

interface RowReport {
  line: number;
  ok: boolean;
  title: string | null;
  genre: string | null;
  condition: string | null;
  price: string | null;
  isbn: string | null;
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

type Step = "choose" | "preview" | "done";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The API reads this many ISBNs per call; the page asks in the same batches. */
const COVER_BATCH = 60;

/**
 * Bulk listing import.
 *
 * The sheet is read in the browser and never uploaded as a file, so it is parsed once and the same
 * parsed rows go to the preview and then to the commit. Nothing is created until the seller presses
 * Import on a preview where every row is clean; the commit re-validates on the server and inserts
 * the whole sheet in one transaction.
 */
export function BulkImport({ sellerType }: { sellerType: "INDIVIDUAL" | "BOOKSTORE" | "ADMIN" }) {
  const router = useRouter();
  const locale = useLocale();
  const tr = (id: StringId) => t(locale, id);
  const [step, setStep] = useState<Step>("choose");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<number | null>(null);
  const [coverProgress, setCoverProgress] = useState<string | null>(null);
  // Reading an .xlsx happens on the server, so the page has to say it is waiting.
  const [reading, setReading] = useState(false);

  async function readFile(file: File | undefined) {
    if (!file) return;
    setParseError(null);
    setReport(null);
    setFileName(file.name);

    // An .xlsx is a zip of XML that no browser parser on this site can open, so the one file is
    // sent to the API to be read and forgotten. A CSV is still read here, in the browser, and is
    // never uploaded as a file. What comes back from either is the same row list.
    if (/\.xlsx$/i.test(file.name) || file.type === XLSX_TYPE) {
      await readXlsx(file);
      return;
    }

    const text = await file.text();
    const sheet = parseCsv(text);
    const mapping = mapSheet(sheet);

    if (mapping.missing.length > 0) {
      setRows([]);
      setParseError(
        tr("bulk.missingCols").replace("{cols}", mapping.missing.join(", ")),
      );
      return;
    }

    setRows(mapping.rows);
    setIgnored(mapping.ignored);

    if (mapping.rows.length === 0) {
      setParseError(tr("bulk.headerOnly"));
    }
  }

  /** The .xlsx path: one upload, the server reads it, and the rows it answers with are the rows. */
  async function readXlsx(file: File) {
    setReading(true);
    try {
      const token = csrfToken() ?? (await fetch("/api/auth/csrf", { credentials: "include" })
        .then((response) => (response.ok ? (response.json() as Promise<{ csrfToken: string }>) : null))
        .then((body) => body?.csrfToken ?? "")
        .catch(() => ""));

      const form = new FormData();
      form.append("sheet", file, file.name);

      const response = await fetch("/api/listings/bulk/sheet", {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json", "X-CSRF-Token": token },
        body: form,
      });

      const text = await response.text();
      const body = text
        ? (JSON.parse(text) as {
            rows?: SheetRow[];
            ignored?: string[];
            missing?: string[];
            sheetProblem?: string | null;
            detail?: string;
          })
        : null;

      if (!response.ok) {
        setRows([]);
        setParseError(body?.detail ?? tr("bulk.sheetFailed"));
        return;
      }

      const read = body?.rows ?? [];
      setRows(read);
      setIgnored(body?.ignored ?? []);

      if (body?.missing && body.missing.length > 0) {
        setParseError(tr("bulk.missingCols").replace("{cols}", body.missing.join(", ")));
        return;
      }
      if (body?.sheetProblem) {
        setParseError(body.sheetProblem);
        return;
      }
      if (read.length === 0) setParseError(tr("bulk.headerOnly"));
    } catch (cause) {
      setRows([]);
      setParseError(cause instanceof Error ? cause.message : tr("bulk.sheetFailed"));
    } finally {
      setReading(false);
    }
  }

  /**
   * Rows with an ISBN get whatever the same lookup the sell form uses already knows: the cover
   * (Google Books first, then Open Library) and, when the sheet left them blank, the publisher,
   * the language and the page count. A lookup that finds nothing is not an error: the covers route
   * still resolves by ISBN, and a blank cell keeps the sheet's own meaning.
   */
  async function fillFromIsbn(next: SheetRow[]): Promise<SheetRow[]> {
    const wanted = next.filter(
      (row) => row.isbn && (!row.coverUrl || !row.publisher || !row.language || !row.pageCount),
    );
    if (wanted.length === 0) return next;

    const byIsbn = new Map<string, LookupFields | null>();
    const unique = Array.from(new Set(wanted.map((row) => row.isbn)));
    let done = 0;

    // The lookup runs on the server now, in batches, so the page is not doing one request per row
    // from the browser and Google's quota is spent once rather than per tab. The batch size is the
    // API's own cap; the progress line counts ISBNs, not batches, because that is what a seller is
    // waiting on.
    for (let start = 0; start < unique.length; start += COVER_BATCH) {
      const batch = unique.slice(start, start + COVER_BATCH);
      setCoverProgress(
        tr("bulk.filling").replace("{done}", String(done)).replace("{total}", String(unique.length)),
      );

      try {
        const answer = await apiMutate<{
          items: { isbn: string; coverUrl: string | null; publisher: string | null; language: string | null; pageCount: number | null }[];
        }>("/api/listings/bulk/covers", "POST", { isbns: batch });

        for (const item of answer?.items ?? []) {
          // A source that answered nothing is a miss, not a guess: the sheet's cell stays as it was.
          byIsbn.set(item.isbn, {
            coverUrl: item.coverUrl,
            publisher: item.publisher,
            language: item.language,
            pageCount: item.pageCount,
          });
        }
      } catch (cause) {
        // A batch that could not be read fills nothing; the sheet's own values stay. A refusal
        // because the lookup is being asked too often says so, rather than looking like a sheet
        // full of books with no cover.
        if (cause instanceof ApiError && cause.status === 429) {
          setError(tr("bulk.coversLimited"));
          break;
        }
      }

      done += batch.length;
    }

    setCoverProgress(null);
    return next.map((row) => {
      const found = row.isbn ? byIsbn.get(row.isbn) : null;
      if (!found) return row;
      return {
        ...row,
        coverUrl: row.coverUrl || found.coverUrl || "",
        publisher: row.publisher || found.publisher || "",
        language: row.language || languageCell(found.language),
        pageCount: row.pageCount || (found.pageCount ? String(found.pageCount) : ""),
      };
    });
  }

  async function preview() {
    setError(null);
    setPending(true);
    try {
      const enriched = await fillFromIsbn(rows);
      setRows(enriched);

      const body = await apiMutate<Report>("/api/listings/bulk/preview", "POST", { rows: enriched });
      setReport(body);
      setStep("preview");
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : tr("bulk.checkFailed"),
      );
    } finally {
      setPending(false);
    }
  }

  async function commit() {
    setError(null);
    setPending(true);
    try {
      const body = await apiMutate<{ created: number; report: Report }>(
        "/api/listings/bulk/commit",
        "POST",
        { rows },
      );
      setCreated(body.created);
      setStep("done");
      router.refresh();
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 400 || cause.status === 409)) {
        // The server re-checked and refused. Show its report rather than a generic failure.
        setError(cause.message);
      } else {
        setError(cause instanceof Error ? cause.message : tr("bulk.importFailed"));
      }
    } finally {
      setPending(false);
    }
  }

  function reset() {
    setStep("choose");
    setRows([]);
    setReport(null);
    setFileName(null);
    setCreated(null);
    setError(null);
    setIgnored([]);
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
          {created === 1 ? tr("bulk.importedOne") : tr("bulk.importedN").replace("{n}", String(created))}
        </p>
        <p className="mt-1.5 text-[13px] text-muted">
          {tr("bulk.doneBody")}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href={hrefFor(locale, "/dashboard")} className={cx(pillBase, pillSize.md, pill.accent)}>
            {tr("bulk.myListings")}
          </Link>
          <button type="button" onClick={reset} className={cx(pillBase, pillSize.md, pill.oatmeal)}>
            {tr("bulk.importAnother")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {step === "choose" && (
        <div className="border border-rule bg-cream-2 p-5 sm:p-6">
          <h2 className={cx(sectionTitle, "text-[20px]")}>{tr("bulk.sheet")}</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
            {tr("bulk.csvNote")}
            {tr("bulk.xlsxNote")}
            {tr("bulk.nothingUploaded")}
          </p>

          <a
            href="/api/listings/bulk/template"
            className={cx(pillBase, pillSize.md, pill.outline, "mt-4")}
          >
            {tr("bulk.downloadTemplate")}
          </a>

          <label
            htmlFor="bulk-file"
            className="mt-4 flex cursor-pointer flex-col items-center gap-2 border border-dashed border-rule-2 bg-cream px-4 py-8 text-brown transition-colors duration-[140ms] ease-out hover:bg-oatmeal"
          >
            <UploadIcon size={20} />
            <span className="text-[13.5px] font-semibold">
              {fileName ?? tr("bulk.choose")}
            </span>
            <span className="text-[12px] text-muted">
              {reading ? tr("bulk.readingSheet") : tr("bulk.oneFile")}
            </span>
          </label>
          <input
            id="bulk-file"
            type="file"
            accept=".csv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(event) => void readFile(event.target.files?.[0])}
          />

          {parseError && (
            <p role="alert" className="mt-3 border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
              {parseError}
            </p>
          )}

          {rows.length > 0 && (
            <p className="mt-3 text-[12.5px] text-brown-2">
              {rows.length} {rows.length === 1 ? "row" : "rows"} read from {fileName}.
              {ignored.length > 0 && ` Columns not used: ${ignored.join(", ")}.`}
            </p>
          )}

          <button
            type="button"
            disabled={rows.length === 0 || pending}
            onClick={() => void preview()}
            className={cx(pillBase, pillSize.lg, pill.accent, "mt-4 w-full")}
          >
            {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
            {pending ? (coverProgress ?? tr("bulk.checking")) : tr("bulk.check")}
          </button>
        </div>
      )}

      {step === "preview" && report && (
        <div className="border border-rule bg-cream-2 p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className={cx(sectionTitle, "text-[20px]")}>
              {report.valid} of {report.total} rows will be imported
            </h2>
            <button type="button" onClick={reset} className={cx(pillBase, pillSize.sm, pill.ghost)}>
              {tr("bulk.chooseAnother")}
            </button>
          </div>

          <p className="mt-1.5 text-[12.5px] leading-relaxed text-brown-2">
            {tr("bulk.previewNote")}
          </p>

          {report.sheetProblems.length > 0 && (
            <ul className="mt-3 space-y-1">
              {report.sheetProblems.map((problem) => (
                <li key={problem} className="border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
                  {problem}
                </li>
              ))}
            </ul>
          )}

          {report.capacity.cap !== null && (
            <p
              className={cx(
                "mt-3 border px-3 py-2 text-[12.5px]",
                report.capacity.exceeded
                  ? "border-accent/40 bg-accent/8 text-accent"
                  : "border-rule bg-cream text-brown-2",
              )}
            >
              {report.capacity.exceeded
                ? `This sheet needs ${report.capacity.requested} slots and your account has ${report.capacity.remaining} left of ${report.capacity.cap}. Remove rows or deactivate listings first.`
                : `${report.capacity.remaining} of ${report.capacity.cap} listing slots are free.`}
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-y border-rule">
                  {[
                    ["line", "Line"],
                    ["title", tr("bulk.colTitle")],
                    ["genre", tr("bulk.colGenre")],
                    ["condition", tr("bulk.colCondition")],
                    ["price", tr("bulk.colPrice")],
                    ["isbn", "ISBN"],
                    ["status", tr("bulk.colStatus")],
                  ].map(([key, head]) => (
                    <th key={key} className="t-label py-2 pr-3 text-muted">
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.line} className="border-b border-rule align-top">
                    <td className="t-index py-2 pr-3">{String(row.line).padStart(3, "0")}</td>
                    <td className="max-w-[220px] truncate py-2 pr-3 text-[13px] text-brown">
                      {row.title ?? "—"}
                    </td>
                    <td className="py-2 pr-3 text-[12.5px] text-brown-2">{row.genre ?? "—"}</td>
                    <td className="py-2 pr-3 text-[12.5px] text-brown-2">{row.condition ?? "—"}</td>
                    <td className="py-2 pr-3 text-[12.5px] tabular-nums text-brown-2">{row.price ?? "—"}</td>
                    <td className="py-2 pr-3 text-[12px] tabular-nums text-muted">{row.isbn ?? "—"}</td>
                    <td className="py-2">
                      {row.ok ? (
                        <span className="text-[12px] font-medium text-brown-2">{tr("bulk.ready")}</span>
                      ) : (
                        <ul className="space-y-0.5">
                          {row.problems.map((problem) => (
                            <li key={`${row.line}-${problem.field}`} className="text-[12px] text-accent">
                              {problem.message}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && (
            <p role="alert" className="mt-3 border border-accent/40 bg-accent/8 px-3 py-2 text-[12.5px] text-accent">
              {error}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pending || report.invalid > 0 || report.valid === 0 || report.capacity.exceeded}
              onClick={() => void commit()}
              className={cx(pillBase, pillSize.lg, pill.accent)}
            >
              {pending ? <SpinnerIcon size={17} className="animate-spin" /> : null}
              {pending
                ? tr("bulk.importing")
                : report.valid === 1
                  ? tr("bulk.importOne")
                  : tr("bulk.importN").replace("{n}", String(report.valid))}
            </button>
            <p className="text-[12px] text-muted">
              {report.invalid > 0
                ? `Fix the ${report.invalid} ${report.invalid === 1 ? "row" : "rows"} marked above, or import a corrected sheet.`
                : tr("bulk.oneTransaction")}
            </p>
          </div>
        </div>
      )}

      {sellerType !== "BOOKSTORE" && (
        <p className="text-[12px] text-muted">
          {tr("bulk.whoCan")}
        </p>
      )}
    </div>
  );
}
