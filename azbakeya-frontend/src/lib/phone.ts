/**
 * The one place a phone number becomes E.164 in the browser: '+', a country code, then the
 * national number, 8 to 15 digits in all.
 *
 * The rules mirror PhoneNumbers on the backend, which is the authority: the server refuses what
 * this accepts, so the two must agree. A leading '+' or '00' is honoured as the country code the
 * person wrote, a local Egyptian mobile (01012345678, 1001234567) is read as Egyptian, and anything
 * else that starts with a trunk 0 is refused rather than guessed at, because padding it with +20
 * is how a London number used to be stored as a broken Egyptian one.
 */

const EGYPT = "20";

/** 01012345678 */
const EGYPTIAN_MOBILE_LOCAL = /^01[0125][0-9]{8}$/;
/** 1001234567 */
const EGYPTIAN_MOBILE_NO_TRUNK = /^1[0125][0-9]{8}$/;
/** 1 followed by 0, 1, 2 or 5 and eight digits, or a landline starting 2-9. */
const EGYPTIAN_NATIONAL = /^(1[0125][0-9]{8}|[2-9][0-9]{8,9})$/;

/** ITU country codes, longest match wins: "20" is Egypt and "2" on its own is not a code. */
const ONE_DIGIT_CODES = new Set(["1", "7"]);
const TWO_DIGIT_CODES = new Set([
  "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46",
  "47", "48", "49", "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63",
  "64", "65", "66", "81", "82", "84", "86", "90", "91", "92", "93", "94", "95", "98",
]);
const THREE_DIGIT_CODES = new Set([
  "211", "212", "213", "216", "218", "220", "221", "222", "223", "224", "225", "226", "227",
  "228", "229", "230", "231", "232", "233", "234", "235", "236", "237", "238", "239", "240",
  "241", "242", "243", "244", "245", "246", "247", "248", "249", "250", "251", "252", "253",
  "254", "255", "256", "257", "258", "260", "261", "262", "263", "264", "265", "266", "267",
  "268", "269", "290", "291", "297", "298", "299", "350", "351", "352", "353", "354", "355",
  "356", "357", "358", "359", "370", "371", "372", "373", "374", "375", "376", "377", "378",
  "379", "380", "381", "382", "383", "385", "386", "387", "389", "420", "421", "423", "500",
  "501", "502", "503", "504", "505", "506", "507", "508", "509", "590", "591", "592", "593",
  "594", "595", "596", "597", "598", "599", "670", "672", "673", "674", "675", "676", "677",
  "678", "679", "680", "681", "682", "683", "685", "686", "687", "688", "689", "690", "691",
  "692", "850", "852", "853", "855", "856", "880", "886", "960", "961", "962", "963", "964",
  "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976", "977", "992",
  "993", "994", "995", "996", "998",
]);

/** How many digits the national number has in the countries a seller here is likely to be in. */
const NATIONAL_LENGTHS: Record<string, [number, number]> = {
  "1": [10, 10],
  "7": [10, 10],
  "20": [9, 10],
  "27": [9, 9],
  "30": [10, 10],
  "31": [9, 9],
  "32": [8, 9],
  "33": [9, 9],
  "34": [9, 9],
  "36": [9, 9],
  "39": [9, 11],
  "40": [9, 9],
  "41": [9, 9],
  "43": [10, 13],
  "44": [10, 10],
  "45": [8, 8],
  "46": [7, 9],
  "47": [8, 8],
  "48": [9, 9],
  "49": [10, 11],
  "51": [9, 9],
  "52": [10, 10],
  "54": [10, 11],
  "55": [10, 11],
  "56": [9, 9],
  "57": [10, 10],
  "58": [10, 10],
  "60": [9, 10],
  "61": [9, 9],
  "62": [9, 11],
  "63": [10, 10],
  "64": [8, 9],
  "65": [8, 8],
  "66": [9, 9],
  "81": [10, 10],
  "82": [9, 10],
  "84": [9, 10],
  "86": [11, 11],
  "90": [10, 10],
  "91": [10, 10],
  "92": [10, 10],
  "93": [9, 9],
  "94": [9, 9],
  "95": [8, 10],
  "98": [10, 10],
  "212": [9, 9],
  "213": [9, 9],
  "216": [8, 8],
  "218": [9, 9],
  "233": [9, 9],
  "234": [10, 10],
  "249": [9, 9],
  "254": [9, 9],
  "880": [10, 10],
  "961": [7, 8],
  "962": [9, 9],
  "963": [9, 9],
  "964": [10, 10],
  "965": [8, 8],
  "966": [9, 9],
  "967": [9, 9],
  "968": [8, 8],
  "970": [9, 9],
  "971": [9, 9],
  "972": [9, 9],
  "973": [8, 8],
  "974": [8, 8],
};

const COUNTRY_NAMES: Record<string, string> = {
  "1": "the United States or Canada",
  "7": "Russia or Kazakhstan",
  "20": "Egypt",
  "27": "South Africa",
  "44": "the United Kingdom",
  "49": "Germany",
  "90": "Turkey",
  "91": "India",
  "92": "Pakistan",
  "961": "Lebanon",
  "962": "Jordan",
  "963": "Syria",
  "964": "Iraq",
  "965": "Kuwait",
  "966": "Saudi Arabia",
  "967": "Yemen",
  "968": "Oman",
  "970": "Palestine",
  "971": "the United Arab Emirates",
  "973": "Bahrain",
  "974": "Qatar",
};

export interface PhoneCheck {
  /** The number as E.164, or null when it is not one. */
  value: string | null;
  /** What is wrong with it, in a sentence, or null when it is fine. */
  problem: string | null;
}

function fail(problem: string): PhoneCheck {
  return { value: null, problem };
}

function splitCountryCode(digits: string): { code: string; national: string } | null {
  for (const length of [1, 2, 3]) {
    if (digits.length <= length) return null;
    const prefix = digits.slice(0, length);
    const known =
      length === 1
        ? ONE_DIGIT_CODES.has(prefix)
        : length === 2
          ? TWO_DIGIT_CODES.has(prefix)
          : THREE_DIGIT_CODES.has(prefix);
    if (!known) continue;
    return { code: prefix, national: digits.slice(length) };
  }
  return null;
}

/** Checks a typed number and returns its E.164 shape, or the reason it is not one. */
export function checkPhone(raw: string | null | undefined): PhoneCheck {
  const value = (raw ?? "").trim();
  if (!value) return fail("Enter a phone number.");
  if (value.length > 40) return fail("That phone number is too long.");

  let digits = "";
  let plus = false;

  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    const code = c.codePointAt(0) ?? 0;

    if (c >= "0" && c <= "9") {
      digits += c;
      continue;
    }
    // Arabic-Indic digits and the extended forms: a number typed on an Arabic keyboard is a number.
    if (code >= 0x0660 && code <= 0x0669) {
      digits += String(code - 0x0660);
      continue;
    }
    if (code >= 0x06f0 && code <= 0x06f9) {
      digits += String(code - 0x06f0);
      continue;
    }
    if (" -()./\u00a0".includes(c)) continue;
    if (c === "+" && i === 0) {
      plus = true;
      continue;
    }
    return fail("Use digits, spaces, dashes and a leading + only.");
  }

  if (!digits) return fail("Enter a phone number.");

  let candidate: string;

  if (plus) {
    candidate = digits;
  } else if (digits.startsWith("00")) {
    candidate = digits.slice(2);
  } else if (digits.startsWith("0")) {
    if (EGYPTIAN_MOBILE_LOCAL.test(digits)) {
      candidate = EGYPT + digits.slice(1);
    } else {
      return fail("Start with + and the country code, for example +20 100 123 4567.");
    }
  } else if (EGYPTIAN_MOBILE_NO_TRUNK.test(digits)) {
    candidate = EGYPT + digits;
  } else if (digits.length >= 10) {
    candidate = digits;
  } else {
    return fail("Include the country code, for example +20 100 123 4567.");
  }

  if (candidate.startsWith("0") || candidate.length < 8 || candidate.length > 15) {
    return fail("That is not a valid international phone number.");
  }

  const split = splitCountryCode(candidate);
  if (!split) {
    return fail("That country code is not one we recognise. Check the number and start it with +.");
  }

  if (!split.national || split.national.startsWith("0")) {
    return fail("That is not a valid phone number for its country.");
  }

  const bounds = NATIONAL_LENGTHS[split.code];
  if (bounds && (split.national.length < bounds[0] || split.national.length > bounds[1])) {
    return fail(
      `That is not a valid phone number for ${COUNTRY_NAMES[split.code] ?? "that country"}.`,
    );
  }

  if (split.code === EGYPT && !EGYPTIAN_NATIONAL.test(split.national)) {
    return fail("That is not a valid Egyptian phone number.");
  }

  return { value: `+${candidate}`, problem: null };
}

/** The E.164 number, or null. The shape the seller contact links and the API both store. */
export function normalisePhone(raw: string | null | undefined): string | null {
  return checkPhone(raw).value;
}
