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
