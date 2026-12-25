/**
 * The rules the sell form applies before it posts, and the translation back from what the API says.
 *
 * Two things live here, and both are pure so they can be tested without a browser:
 *
 *   1. `validateListing` — the same shape the API's ListingValidator enforces, in the order the form
 *      shows the fields. A draft is checked only for the rules the API applies to every listing, so
 *      saving a draft still works with half a form filled in.
 *   2. `mapApiFieldErrors` — the API names its fields the way the database does (`isbn13`,
 *      `priceEgp`, `districtId`). This is the one place that turns those names into form fields, so a
 *      message about the ISBN lands under the ISBN box instead of under the title.
 */

export type FieldKey =
  | "title"
  | "author"
  | "isbn"
  | "publisher"
  | "edition"
  | "pageCount"
  | "publishedYear"
  | "language"
  | "genre"
  | "quantity"
  | "description"
  | "price"
  | "listingType"
  | "condition"
  | "governorate"
  | "district"
  | "whatsapp"
  | "facebook";

/** The DOM id of the control each field is shown in. The summary links to these. */
export const FIELD_IDS: Record<FieldKey, string> = {
  title: "sell-title",
  author: "sell-author",
  isbn: "sell-isbn",
  publisher: "sell-publisher",
  edition: "sell-edition",
  pageCount: "sell-pages",
  publishedYear: "sell-year",
  language: "sell-language",
  genre: "sell-genre",
  quantity: "sell-quantity",
  description: "sell-description",
  price: "sell-price",
  listingType: "sell-listing-type",
  condition: "sell-condition",
  governorate: "sell-governorate",
  district: "sell-district",
  whatsapp: "sell-whatsapp",
  facebook: "sell-facebook",
};

/** The words the summary uses, so a seller reads "Pages", not "pageCount". */
export const FIELD_LABELS: Record<FieldKey, string> = {
  title: "Title",
  author: "Author",
  isbn: "ISBN",
  publisher: "Publisher",
  edition: "Edition",
  pageCount: "Pages",
  publishedYear: "Publication year",
  language: "Language",
  genre: "Genre",
  quantity: "Available copies",
  description: "Description",
  price: "Your price",
  listingType: "Listing type",
  condition: "Condition",
  governorate: "Governorate",
  district: "District",
  whatsapp: "WhatsApp number",
  facebook: "Facebook profile",
};

/** The order the form shows them in: the summary reads the same way the page does. */
export const FIELD_ORDER: FieldKey[] = [
  "title",
  "author",
  "isbn",
  "publisher",
  "edition",
  "pageCount",
  "publishedYear",
  "language",
  "genre",
  "quantity",
  "description",
  "listingType",
  "condition",
  "price",
  "governorate",
  "district",
  "whatsapp",
  "facebook",
];

export type FieldErrors = Partial<Record<FieldKey, string>>;

export interface Issue {
  field: FieldKey;
  label: string;
  message: string;
}

export interface ListingValues {
  title: string;
  author: string;
  isbn: string;
  publisher: string;
  edition: string;
  pageCount: string;
  publishedYear: string;
  quantity: string;
  description: string;
  price: string;
  listingType: string;
  governorate: string;
  district: string;
}

/** Errors as an ordered list, for the summary at the top of the form. */
export function orderIssues(errors: FieldErrors): Issue[] {
  return FIELD_ORDER.filter((field) => errors[field]).map((field) => ({
    field,
    label: FIELD_LABELS[field],
    message: errors[field] as string,
  }));
}

/** The first field with a message, in page order: the one the form scrolls to and focuses. */
export function firstInvalidField(errors: FieldErrors): FieldKey | null {
  return FIELD_ORDER.find((field) => Boolean(errors[field])) ?? null;
}

/**
 * A valid ISBN in its 13-digit form, or null.
 *
 * The lookup accepts a 10-digit ISBN and so does a seller reading the barcode on an old paperback,
 * but the API stores ISBN-13 only. A 10-digit ISBN is therefore converted here (978 prefix, check
 * digit recomputed) instead of being sent as ten digits and refused with a message about the title.
 */
export function isbn13From(raw: string): string | null {
  const digits = (raw ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();

  if (digits.length === 13) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(digits[12]) ? digits : null;
  }

  if (digits.length === 10) {
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      const value = digits[i] === "X" ? 10 : Number(digits[i]);
      if (Number.isNaN(value)) return null;
      sum += value * (10 - i);
    }
    if (sum % 11 !== 0) return null;

    const body = `978${digits.slice(0, 9)}`;
    let total = 0;
    for (let i = 0; i < 12; i++) total += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
    return `${body}${(10 - (total % 10)) % 10}`;
  }

  return null;
}

export interface ValidateOptions {
  /** An exchange listing carries no price. */
  exchangeOnly: boolean;
  /**
   * "active" applies every rule; "draft" applies only the ones the API refuses whatever the status,
   * so a half-filled draft still saves.
   */
  mode: "active" | "draft";
}

/**
 * What is wrong with the form, field by field. Empty means the form can be posted.
 */
export function validateListing(values: ListingValues, options: ValidateOptions): FieldErrors {
  const errors: FieldErrors = {};
  const active = options.mode === "active";

  if (active) {
    if (!values.title.trim()) errors.title = "Add the book title.";
    else if (values.title.trim().length < 2) errors.title = "The title needs at least two characters.";
    else if (values.title.trim().length > 200) errors.title = "Keep the title under 200 characters.";

    // The author and the description are optional: the whole details section is. A seller with a
    // photo, a price, a title and a condition has everything the listing needs.
  }

  // The API refuses these on a draft too, so they are checked in both modes.
  if (values.title.trim().length > 200) errors.title = "Keep the title under 200 characters.";
  if (values.description.length > 4000)
    errors.description = "Keep the description under 4000 characters.";
  if (values.publisher.trim().length > 200)
    errors.publisher = "Keep the publisher under 200 characters.";
  if (values.edition.trim().length > 120)
    errors.edition = "Keep the edition under 120 characters.";

  if (values.isbn.trim() && !isbn13From(values.isbn))
    errors.isbn = "ISBN-13 must be 13 digits with a valid check digit. Leave it empty if the book has none.";

  if (values.pageCount.trim()) {
    const pages = Number(values.pageCount);
    if (!Number.isInteger(pages) || pages < 1 || pages > 20000)
      errors.pageCount = "Pages must be a whole number between 1 and 20000, or left empty.";
  }

  // A publication year is either empty or a plausible printing year. Empty is a real answer: an old
  // Arabic edition often carries none, and a year nobody knows is not a year to guess at.
  if (values.publishedYear.trim()) {
    const year = Number(values.publishedYear);
    if (!Number.isInteger(year) || year < 1500 || year > 2100)
      errors.publishedYear =
        "Publication year must be four digits between 1500 and 2100, or left empty.";
  }

  // An empty count is one copy, which is what most sellers have; only a count that was typed and
  // is not a real number is refused.
  if (values.quantity.trim()) {
    const quantity = Number(values.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      if (active) errors.quantity = "At least one copy.";
    } else if (quantity > 10000) {
      errors.quantity = "That is more copies than one listing can carry.";
    }
  }

  // A price is needed even for a draft: the database refuses a SALE listing without one, so a
  // draft that looked saved and then failed with a 500 would be worse than saying so here.
  if (!options.exchangeOnly) {
    if (!values.price.trim())
      errors.price = active ? "Set your price in EGP." : "A draft still needs a price. You can change it later.";
    else if (!Number.isFinite(Number(values.price)) || Number(values.price) <= 0)
      errors.price = "Use a price above zero.";
    else if (Number(values.price) > 9_999_999.99) errors.price = "That price is too large.";
  }

  if (active) {
    if (!values.governorate.trim())
      errors.governorate = "Choose a governorate from the list.";
    if (!values.district.trim()) errors.district = "Choose a district from the list.";
  }

  return errors;
}

/**
 * The API's field names, in the form's terms. Anything not listed here is a form-level problem
 * (the storage being down, the session expiring) and is shown at the top rather than pinned to a
 * field it has nothing to do with.
 */
const API_FIELDS: Record<string, FieldKey | null> = {
  title: "title",
  authorText: "author",
  isbn13: "isbn",
  description: "description",
  priceEgp: "price",
  quantity: "quantity",
  publisher: "publisher",
  edition: "edition",
  pageCount: "pageCount",
  publicationYear: "publishedYear",
  language: "language",
  genreId: "genre",
  governorateId: "governorate",
  districtId: "district",
  listingType: "listingType",
  condition: "condition",
  whatsappNumber: "whatsapp",
  facebookUrl: "facebook",
  coverUrl: null,
  sourceMethod: null,
  status: null,
};

export interface MappedApiErrors {
  fieldErrors: FieldErrors;
  /** Messages with no field of their own: shown in the summary, not beside an input. */
  formLevel: string[];
}

/**
 * What the API refused, put where the seller can see it. A validation problem arrives as
 * `errors: { isbn13: ["ISBN-13 must be 13 digits..."] }`; a plain problem arrives as a sentence.
 */
export function mapApiFieldErrors(
  fieldErrors: Record<string, string[] | undefined> | undefined,
  fallbackMessage?: string,
): MappedApiErrors {
  const mapped: FieldErrors = {};
  const formLevel: string[] = [];

  for (const [name, messages] of Object.entries(fieldErrors ?? {})) {
    const message = messages?.find((item) => item && item.trim());
    if (!message) continue;

    const field = API_FIELDS[name];
    if (field && !mapped[field]) mapped[field] = message;
    else if (!field) formLevel.push(message);
  }

  if (formLevel.length === 0 && Object.keys(mapped).length === 0 && fallbackMessage?.trim())
    formLevel.push(fallbackMessage.trim());

  return { fieldErrors: mapped, formLevel };
}

/**
 * What the seller is told when a photo did not upload. The storage being unconfigured is the one
 * case that used to fail silently: the photo simply never appeared on the listing.
 */
export function photoFailureMessage(status: number, detail?: string | null): string {
  if (status === 503)
    // The reader cannot act on where our storage lives, so the sentence says what they can act on:
    // the photo did not save and the listing is untouched. The Arabic says the same thing.
    return "The photo could not be saved just now. The listing itself is not affected.";
  if (status === 409) return "This listing already has the maximum number of photos.";
  if (status === 413) return "That image is too large. Use one under 5 MB.";
  if (status === 403) return "The upload link expired. Add the photo again.";
  if (status === 0) return "The photo was not sent. Check your connection and try again.";
  return detail?.trim() || "The photo was not uploaded.";
}
