import test from "node:test";
import assert from "node:assert/strict";
import {
  firstInvalidField,
  isbn13From,
  mapApiFieldErrors,
  orderIssues,
  photoFailureMessage,
  validateListing,
  type ListingValues,
} from "./listing-form.ts";

/**
 * Two things went wrong in the sell form and both are checked here.
 *
 * The ISBN message landed under the Title box: the form caught every API error and wrote it into
 * `errors.title`, whatever field the API had actually named. And pressing Publish with an empty form
 * said nothing at all, because the client-side rules never produced a list the page could show.
 */

const VALID: ListingValues = {
  title: "مقدمة في علم النفس",
  author: "أحمد عز",
  isbn: "9780062315007",
  publisher: "HarperOne",
  edition: "",
  pageCount: "",
  publishedYear: "",
  quantity: "1",
  description: "Copy in good condition, no writing inside.",
  price: "150",
  listingType: "For Sale",
  governorate: "Cairo",
  district: "Nasr City",
};

const ACTIVE = { exchangeOnly: false, mode: "active" as const };

test("a complete listing has nothing to report", () => {
  assert.deepEqual(validateListing(VALID, ACTIVE), {});
});

test("an empty publication year is a real answer, not a missing one", () => {
  assert.deepEqual(validateListing({ ...VALID, publishedYear: "" }, ACTIVE), {});
  assert.deepEqual(validateListing({ ...VALID, publishedYear: "2019" }, ACTIVE), {});
  assert.deepEqual(validateListing({ ...VALID, publishedYear: "1890" }, ACTIVE), {});
});

test("a publication year that cannot be a printing year is refused, and lands under its own box", () => {
  for (const year of ["19", "1499", "2200", "20190"]) {
    const errors = validateListing({ ...VALID, publishedYear: year }, ACTIVE);
    assert.ok(errors.publishedYear, `expected a message for ${year}`);
    assert.equal(firstInvalidField(errors), "publishedYear");
  }
});

test("the API's name for the year lands under the year box", () => {
  const mapped = mapApiFieldErrors({ publicationYear: ["Publication year must be between 1500 and 2100, or left empty."] });
  assert.ok(mapped.fieldErrors.publishedYear);
  assert.deepEqual(mapped.formLevel, []);
});

test("an empty form reports only what a listing cannot go without", () => {
  const errors = validateListing(
    { ...VALID, title: "", author: "", description: "", price: "", quantity: "", district: "" },
    ACTIVE,
  );

  // The title is optional now too: a photo and a price are enough to publish, and the author, the
  // description and the copy count were already optional. What is left is the price and the place.
  assert.deepEqual(
    orderIssues(errors).map((issue) => issue.field),
    ["price", "district"],
  );
  assert.equal(firstInvalidField(errors), "price");
});

test("an empty copy count is one copy, and a typed one is still checked", () => {
  assert.equal(validateListing({ ...VALID, quantity: "" }, ACTIVE).quantity, undefined);
  assert.equal(validateListing({ ...VALID, quantity: "0" }, ACTIVE).quantity, "At least one copy.");
  assert.equal(validateListing({ ...VALID, quantity: "2" }, ACTIVE).quantity, undefined);
});

test("edition and pages are optional", () => {
  const errors = validateListing({ ...VALID, edition: "", pageCount: "" }, ACTIVE);
  assert.deepEqual(errors, {});
});

test("a page count that is not a real count is refused, and an empty one is not", () => {
  assert.equal(validateListing({ ...VALID, pageCount: "0" }, ACTIVE).pageCount?.includes("1 and 20000"), true);
  assert.equal(validateListing({ ...VALID, pageCount: "20001" }, ACTIVE).pageCount !== undefined, true);
  assert.equal(validateListing({ ...VALID, pageCount: "" }, ACTIVE).pageCount, undefined);
});

test("a bad ISBN is reported on the ISBN field, never on the title", () => {
  const errors = validateListing({ ...VALID, isbn: "1234567890123" }, ACTIVE);
  assert.equal(errors.title, undefined);
  assert.match(errors.isbn ?? "", /ISBN-13 must be 13 digits/);
});

test("an ISBN-10 is converted to ISBN-13 instead of being refused", () => {
  // 0-306-40615-2 is the standard worked example.
  assert.equal(isbn13From("0306406152"), "9780306406157");
  assert.equal(isbn13From("978-0-306-40615-7"), "9780306406157");
  assert.equal(isbn13From("0306406153"), null);
  assert.equal(validateListing({ ...VALID, isbn: "0306406152" }, ACTIVE).isbn, undefined);
});

test("an exchange listing needs no price", () => {
  const errors = validateListing({ ...VALID, listingType: "Exchange", price: "" }, {
    exchangeOnly: true,
    mode: "active",
  });
  assert.equal(errors.price, undefined);
});

test("a draft keeps only the rules the API and the database apply whatever the status", () => {
  const errors = validateListing(
    { ...VALID, title: "", description: "", isbn: "1234567890123" },
    { exchangeOnly: false, mode: "draft" },
  );

  assert.equal(errors.title, undefined);
  assert.equal(errors.description, undefined);
  assert.match(errors.isbn ?? "", /ISBN-13/);
});

test("a draft still needs a price, and says so in its own words", () => {
  const errors = validateListing({ ...VALID, price: "" }, { exchangeOnly: false, mode: "draft" });
  assert.match(errors.price ?? "", /draft still needs a price/);

  const exchange = validateListing(
    { ...VALID, listingType: "Exchange", price: "" },
    { exchangeOnly: true, mode: "draft" },
  );
  assert.equal(exchange.price, undefined);
});

test("an API validation problem lands under the field the API named", () => {
  const { fieldErrors, formLevel } = mapApiFieldErrors({
    isbn13: ["ISBN-13 must be 13 digits with a valid check digit."],
  });

  assert.equal(fieldErrors.isbn, "ISBN-13 must be 13 digits with a valid check digit.");
  assert.equal(fieldErrors.title, undefined);
  assert.deepEqual(formLevel, []);
});

test("every field the API can name has a form field to land on", () => {
  const { fieldErrors, formLevel } = mapApiFieldErrors({
    title: ["Enter the book title."],
    authorText: ["Author is too long."],
    priceEgp: ["A price in EGP is required for SALE and BOTH listings."],
    quantity: ["An active listing needs at least one copy available."],
    pageCount: ["Pages must be between 1 and 20000, or left empty."],
    edition: ["Keep the edition under 120 characters."],
    publisher: ["Keep the publisher under 200 characters."],
    description: ["Keep the description under 4000 characters."],
    governorateId: ["Choose a governorate."],
    districtId: ["Choose a district."],
    genreId: ["Choose a genre."],
    language: ["Language must be one of ar, en, fr, de, other."],
    whatsappNumber: ["Enter a number that works internationally."],
    facebookUrl: ["Paste your profile link."],
  });

  assert.deepEqual(formLevel, []);
  assert.deepEqual(Object.keys(fieldErrors).sort(), [
    "author",
    "description",
    "district",
    "edition",
    "facebook",
    "genre",
    "governorate",
    "isbn",
    "language",
    "pageCount",
    "price",
    "publisher",
    "quantity",
    "title",
    "whatsapp",
  ].filter((key) => key !== "isbn").sort());
});

test("a problem with no field of its own is shown in the summary, not on the title", () => {
  const { fieldErrors, formLevel } = mapApiFieldErrors(
    { coverUrl: ["The cover must be an http or https image link."] },
    "The listing was not saved.",
  );

  assert.equal(fieldErrors.title, undefined);
  assert.deepEqual(formLevel, ["The cover must be an http or https image link."]);
});

test("a plain failure keeps its sentence", () => {
  const { fieldErrors, formLevel } = mapApiFieldErrors(undefined, "The listing was not saved.");
  assert.deepEqual(fieldErrors, {});
  assert.deepEqual(formLevel, ["The listing was not saved."]);
});

test("an unconfigured photo store says so instead of losing the photo quietly", () => {
  assert.match(photoFailureMessage(503), /could not be saved/);
  assert.match(photoFailureMessage(409), /maximum number of photos/);
  assert.match(photoFailureMessage(413), /too large/);
});
