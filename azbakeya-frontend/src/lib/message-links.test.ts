import test from "node:test";
import assert from "node:assert/strict";
import { splitMessageLinks } from "./message-links.ts";

test("plain words are one piece of text", () => {
  assert.deepEqual(splitMessageLinks("النسخة دي متاحة؟"), [{ kind: "text", value: "النسخة دي متاحة؟" }]);
  assert.deepEqual(splitMessageLinks(""), []);
});

test("an address in a sentence becomes a link and the words stay words", () => {
  assert.deepEqual(splitMessageLinks("more photos: https://example.com/a?b=1 ok"), [
    { kind: "text", value: "more photos: " },
    { kind: "link", value: "https://example.com/a?b=1" },
    { kind: "text", value: " ok" },
  ]);
});

test("punctuation after an address belongs to the sentence", () => {
  assert.deepEqual(splitMessageLinks("see https://example.com/x."), [
    { kind: "text", value: "see " },
    { kind: "link", value: "https://example.com/x" },
    { kind: "text", value: "." },
  ]);
  assert.deepEqual(splitMessageLinks("(https://example.com/x)"), [
    { kind: "text", value: "(" },
    { kind: "link", value: "https://example.com/x" },
    { kind: "text", value: ")" },
  ]);
});

test("only http and https are links, and a scheme alone is not one", () => {
  assert.deepEqual(splitMessageLinks("javascript:alert(1)"), [{ kind: "text", value: "javascript:alert(1)" }]);
  assert.deepEqual(splitMessageLinks("ftp://example.com/file"), [{ kind: "text", value: "ftp://example.com/file" }]);
  assert.deepEqual(splitMessageLinks("www.example.com"), [{ kind: "text", value: "www.example.com" }]);
  assert.deepEqual(splitMessageLinks("https://"), [{ kind: "text", value: "https://" }]);
});

test("markup in a message stays text", () => {
  const pieces = splitMessageLinks('<a href="https://evil.example">x</a>');
  assert.ok(pieces.every((piece) => piece.kind === "text" || piece.value.startsWith("https://evil.example")));
  assert.equal(pieces.map((piece) => piece.value).join(""), '<a href="https://evil.example">x</a>');
});

test("two addresses in one message are two links", () => {
  const pieces = splitMessageLinks("https://a.example/1 and https://b.example/2");
  assert.deepEqual(pieces.filter((piece) => piece.kind === "link").map((piece) => piece.value), [
    "https://a.example/1",
    "https://b.example/2",
  ]);
});

test("a very long address is one piece, so the bubble can break it", () => {
  const long = "https://example.com/" + "a".repeat(300);
  assert.deepEqual(splitMessageLinks(long), [{ kind: "link", value: long }]);
});
