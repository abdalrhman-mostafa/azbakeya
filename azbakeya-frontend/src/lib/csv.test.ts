import test from "node:test";
import assert from "node:assert/strict";
import { mapSheet, parseCsv, SHEET_COLUMNS } from "./csv.ts";

/**
 * The sheet parser is the contract with the template the API hands out, so the columns it reads have
 * to be the columns the template writes. `page_count` was added for the ISBN lookup's page count:
 * an older sheet without it must still import, and a sheet with it must carry the value through.
 */

const HEADER =
  "title,author,publisher,condition,price,genre,isbn,copies,page_count,cover_url,governorate,district,language,branch";

test("the template's columns and the parser's columns are the same list", () => {
  assert.deepEqual(SHEET_COLUMNS, [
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
  ]);
});

test("a page count in the sheet reaches the row", () => {
  const sheet = parseCsv(
    `${HEADER}\r\n"Utopia",Ahmed Khaled Tewfik,Dar El Shorouk,Good,120,fiction,9789770933077,1,186,,Cairo,Nasr City,ar,\r\n`,
  );
  const { rows, missing } = mapSheet(sheet);

  assert.equal(missing.length, 0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pageCount, "186");
  assert.equal(rows[0].isbn, "9789770933077");
});

test("an older sheet with no page_count column still imports", () => {
  const sheet = parseCsv(
    "title,author,publisher,condition,price,genre,isbn,copies,governorate,district\r\n" +
      "Utopia,Ahmed Khaled Tewfik,Dar El Shorouk,Good,120,fiction,9789770933077,1,Cairo,Nasr City\r\n",
  );
  const { rows, missing } = mapSheet(sheet);

  assert.equal(missing.length, 0, `unexpected missing columns: ${missing.join(", ")}`);
  assert.equal(rows[0].pageCount, "");
});

test("a sheet missing a required column says which one", () => {
  const sheet = parseCsv("title,author,condition,price,genre,isbn,copies,governorate,district\r\n");
  const { missing } = mapSheet(sheet);
  assert.deepEqual(missing, ["publisher"]);
});

/**
 * The sheet the API actually hands out, imported untouched.
 *
 * GET /api/listings/bulk/template writes exactly these two rows (see
 * Azbakeya.Modules.Catalog/BulkImportEndpoints.cs). The second title contains a comma inside quotes,
 * and the old parser stripped the quotes in its first pass, so that one field became two cells and
 * every column after it shifted by one: a price read as a genre, a governorate read as a district.
 * This test is the shipped template, so the next parser change fails here instead of in a seller's
 * import.
 */
const SHIPPED_TEMPLATE =
  `${HEADER}\r\n` +
  "مئة عام من العزلة,Márquez,دار التنوير,Good,120,Fiction,9789953891231,1,417,,القاهرة,مدينة نصر,ar,\r\n" +
  '"The Hobbit, or There and Back Again",Tolkien,Allen & Unwin,Like New,250,fantasy,9780261102217,2,310,,Giza,Dokki,en,\r\n';

test("the shipped template imports with nothing missing and nothing shifted", () => {
  const sheet = parseCsv(SHIPPED_TEMPLATE);
  const { rows, missing, ignored } = mapSheet(sheet);

  assert.deepEqual(missing, [], "the template must supply every column the importer needs");
  assert.deepEqual(ignored, [], "the template must not carry columns the importer ignores");
  assert.equal(rows.length, 2);

  assert.deepEqual(
    [rows[0].title, rows[0].author, rows[0].price, rows[0].genre, rows[0].governorate, rows[0].district],
    ["مئة عام من العزلة", "Márquez", "120", "Fiction", "القاهرة", "مدينة نصر"],
  );

  assert.deepEqual(
    [rows[1].title, rows[1].author, rows[1].publisher, rows[1].price, rows[1].genre, rows[1].governorate, rows[1].district],
    ["The Hobbit, or There and Back Again", "Tolkien", "Allen & Unwin", "250", "fantasy", "Giza", "Dokki"],
  );

  // The whole point: no row may end up with more cells than there are columns.
  for (const row of sheet.rows) {
    assert.equal(row.cells.length, SHEET_COLUMNS.length, `line ${row.line} has ${row.cells.length} cells`);
  }
});
