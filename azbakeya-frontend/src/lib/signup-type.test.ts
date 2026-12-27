// The account type a person chose before the Google round trip. Every case below is one that put a
// bookshop into the wrong shape: a word the form uses ("Bookstore"), a word the API uses
// ("BOOKSTORE"), a cookie that is not there, and a cookie holding something nobody typed.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  SIGNUP_TYPE_COOKIE,
  clearedSignupTypeCookie,
  normaliseSignupType,
  readSignupTypeCookie,
  signupTypeCookie,
} from "./signup-type.ts";

test("both vocabularies answer the same question", () => {
  assert.equal(normaliseSignupType("Bookstore"), "BOOKSTORE");
  assert.equal(normaliseSignupType("BOOKSTORE"), "BOOKSTORE");
  assert.equal(normaliseSignupType("bookshop"), "BOOKSTORE");
  assert.equal(normaliseSignupType("Individual"), "INDIVIDUAL");
  assert.equal(normaliseSignupType(" INDIVIDUAL "), "INDIVIDUAL");
});

test("nothing chosen, or something nobody offers, is no answer rather than a guess", () => {
  assert.equal(normaliseSignupType(""), null);
  assert.equal(normaliseSignupType(null), null);
  assert.equal(normaliseSignupType(undefined), null);
  assert.equal(normaliseSignupType("ADMIN"), null);
});

test("the cookie comes back out of a Cookie header beside the others", () => {
  const header = `azb_session=abc; ${SIGNUP_TYPE_COOKIE}=BOOKSTORE; other=1`;
  assert.equal(readSignupTypeCookie(header), "BOOKSTORE");
  assert.equal(readSignupTypeCookie(`${SIGNUP_TYPE_COOKIE}=individual`), "INDIVIDUAL");
  assert.equal(readSignupTypeCookie("azb_session=abc"), null);
  assert.equal(readSignupTypeCookie(`${SIGNUP_TYPE_COOKIE}=nonsense`), null);
  assert.equal(readSignupTypeCookie(""), null);
  assert.equal(readSignupTypeCookie(null), null);
});

test("what is written expires, and what is cleared is gone", () => {
  assert.match(signupTypeCookie("BOOKSTORE"), /^azb_signup_type=BOOKSTORE; path=\/; max-age=1800/);
  assert.match(clearedSignupTypeCookie(), /max-age=0/);
});
