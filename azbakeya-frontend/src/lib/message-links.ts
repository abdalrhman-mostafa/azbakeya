/**
 * The pieces of a message: plain words, and the addresses in it that a reader can press.
 *
 * A link typed into a message was dead text, so a seller who sent "here are more photos,
 * https://…" sent something the reader had to copy by hand. Splitting the text here rather than
 * rendering it as HTML is the whole safety story: every piece goes back out as text, so a message
 * can never become markup, and only an address that starts with http or https ever becomes a link.
 * Anything else - `javascript:`, `data:`, a bare `www.` - stays words on the screen.
 */

export type MessagePiece = { kind: "text" | "link"; value: string };

/** A run of characters that could be an address: no spaces, no quotes, no angle brackets. */
const CANDIDATE = /https?:\/\/[^\s<>"'`]+/gi;
/** Punctuation a sentence puts after an address, and that is not part of it. */
const TRAILING = /[.,;:!?)\]]+$/;

export function splitMessageLinks(body: string): MessagePiece[] {
  if (!body) return [];

  const pieces: MessagePiece[] = [];
  let last = 0;

  for (const match of body.matchAll(CANDIDATE)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const trimmed = raw.replace(TRAILING, "");

    // A scheme and nothing else is not an address.
    const afterScheme = trimmed.replace(/^https?:\/\//i, "");
    if (afterScheme.length === 0) continue;

    if (start > last) pieces.push({ kind: "text", value: body.slice(last, start) });
    pieces.push({ kind: "link", value: trimmed });

    // The punctuation the trim took off belongs to the sentence, not to the address.
    last = start + trimmed.length;
  }

  if (last < body.length) pieces.push({ kind: "text", value: body.slice(last) });
  return pieces;
}
