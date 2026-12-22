/**
 * A small CSV reader, enough for a sheet a person filled in Excel and saved as CSV.
 *
 * It handles what Excel actually writes: a BOM, CRLF or LF line endings, quoted fields that contain
 * the delimiter or a line break, doubled quotes inside a quoted field, and both comma and semicolon
 * delimiters (a Windows machine set to an Arabic or European locale writes semicolons).
 *
 * It is deliberately not a full RFC 4180 implementation with type guessing: every cell stays a
 * string, and the API decides what each one means.
 */

export interface ParsedSheet {
  headers: string[];
  rows: { line: number; cells: string[] }[];
  delimiter: string;
}

function detectDelimiter(headerLine: string): string {
  const counts: Record<string, number> = {
    ",": (headerLine.match(/,/g) ?? []).length,
    ";": (headerLine.match(/;/g) ?? []).length,
    "\t": (headerLine.match(/\t/g) ?? []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ",";
}

export function parseCsv(input: string): ParsedSheet {
  const text = input.replace(/^\uFEFF/, "");

  // Split into records first, so a quoted field may contain a newline.
  const records: { line: number; text: string }[] = [];
  let current = "";
  let line = 1;
  let recordStartLine = 1;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '"') {
      // The quotes stay in the record. This pass only needs them to know whether a newline ends the
      // record; splitRecord needs them to know whether a comma ends the cell. Stripping them here
      // was the bug: "The Hobbit, or There and Back Again" became two cells because by the time the
      // field pass ran, nothing marked the comma as quoted.
      current += char;
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      records.push({ line: recordStartLine, text: current });
      current = "";
      line++;
      recordStartLine = line;
      continue;
    }

    current += char;
  }

  if (current.trim().length > 0) records.push({ line: recordStartLine, text: current });

  const nonEmpty = records.filter((record) => record.text.trim().length > 0);
  if (nonEmpty.length === 0) return { headers: [], rows: [], delimiter: "," };

  const delimiter = detectDelimiter(nonEmpty[0].text);
  const headers = splitRecord(nonEmpty[0].text, delimiter).map((cell) => cell.trim().toLowerCase());

  const rows = nonEmpty.slice(1).map((record) => ({
    line: record.line,
    cells: splitRecord(record.text, delimiter),
  }));

  return { headers, rows, delimiter };
}

function splitRecord(record: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < record.length; i++) {
    const char = record[i];

    if (char === '"') {
      if (inQuotes && record[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && char === delimiter) {
      cells.push(cell);
      cell = "";
      continue;
    }

    cell += char;
  }

  cells.push(cell);
  return cells;
}

/** The header names the API's template writes, and the only ones it reads. */
export const SHEET_COLUMNS = [
  "title",
  "author",
  "publisher",
  "condition",
  "price",
  "genre",
  "isbn",
  "copies",
  "page_count",
  "cover_url",
  "governorate",
  "district",
  "language",
  "branch",
] as const;

/**
 * The header names an Arabic sheet may carry, mapped onto the columns the importer reads. The
 * English header stays accepted, so a sheet exported before this existed still imports.
 */
export const SHEET_COLUMN_ALIASES: Record<string, string> = {
  "العنوان": "title",
  "المؤلف": "author",
  "الناشر": "publisher",
  "حالة الكتاب": "condition",
  "السعر": "price",
  "التصنيف": "genre",
  "ردمك": "isbn",
  "عدد النسخ": "copies",
  "عدد الصفحات": "page_count",
  "رابط الغلاف": "cover_url",
  "المحافظة": "governorate",
  "الحي": "district",
  "اللغة": "language",
  "الفرع": "branch",
};

export interface SheetRow {
  line: number;
  title: string;
  author: string;
  publisher: string;
  condition: string;
  price: string;
  genre: string;
  isbn: string;
  copies: string;
  pageCount: string;
  coverUrl: string;
  governorate: string;
  district: string;
  language: string;
  branch: string;
}

export interface SheetMapping {
  rows: SheetRow[];
  /** Headers in the file that the importer does not use, so the preview can say so. */
  ignored: string[];
  missing: string[];
}

export function mapSheet(sheet: ParsedSheet): SheetMapping {
  const index = new Map<string, number>();
  sheet.headers.forEach((header, position) => {
    // A header is read in either language; the Arabic one is the column's name in Arabic.
    const name = SHEET_COLUMN_ALIASES[header] ?? header;
    if (!index.has(name)) index.set(name, position);
  });

  const cell = (cells: string[], name: string): string => {
    const position = index.get(name);
    return position === undefined ? "" : (cells[position] ?? "").trim();
  };

  const missing = SHEET_COLUMNS.filter(
    (column) =>
      column !== "cover_url" &&
      column !== "branch" &&
      column !== "language" &&
      column !== "page_count" &&
      !index.has(column),
  );
  const ignored = sheet.headers.filter(
    (header) =>
      header &&
      !(SHEET_COLUMNS as readonly string[]).includes(header) &&
      !(header in SHEET_COLUMN_ALIASES),
  );

  const rows = sheet.rows
    .map((row) => ({
      line: row.line,
      title: cell(row.cells, "title"),
      author: cell(row.cells, "author"),
      publisher: cell(row.cells, "publisher"),
      condition: cell(row.cells, "condition"),
      price: cell(row.cells, "price"),
      genre: cell(row.cells, "genre"),
      isbn: cell(row.cells, "isbn"),
      copies: cell(row.cells, "copies"),
      pageCount: cell(row.cells, "page_count"),
      coverUrl: cell(row.cells, "cover_url"),
      governorate: cell(row.cells, "governorate"),
      district: cell(row.cells, "district"),
      language: cell(row.cells, "language"),
      branch: cell(row.cells, "branch"),
    }))
    // A row of empty cells (a trailing blank line in Excel) is not a row.
    .filter((row) => SHEET_COLUMNS.some((column) => String(row[toKey(column)] ?? "").length > 0));

  return { rows, ignored, missing };
}

function toKey(column: (typeof SHEET_COLUMNS)[number]): keyof SheetRow {
  return column === "cover_url" ? "coverUrl" : (column as keyof SheetRow);
}
