import test from "node:test";
import assert from "node:assert/strict";
import { barePath, ownsScreen } from "./chrome.ts";

test("the conversation page owns the screen in both languages, with or without a trailing slash", () => {
  for (const path of ["/messages", "/messages/", "/en/messages", "/en/messages/", "/messages?c=abc", "/en/messages/?c=abc"]) {
    assert.equal(ownsScreen(path), true, path);
  }
});

test("no other page does", () => {
  for (const path of ["/", "/en", "/browse", "/en/browse", "/messages-archive", "/en/messages-archive", "/m", "/profile"]) {
    assert.equal(ownsScreen(path), false, path);
  }
});

test("the bare path drops the locale and the trailing slash, and keeps the root as the root", () => {
  assert.equal(barePath("/en"), "/");
  assert.equal(barePath("/en/"), "/");
  assert.equal(barePath("/"), "/");
  assert.equal(barePath("/en/browse/"), "/browse");
  assert.equal(barePath("/browse"), "/browse");
  assert.equal(barePath("/enquiry"), "/enquiry");
});
