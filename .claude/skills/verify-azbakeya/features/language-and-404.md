# Language and unknown routes

The switch between Arabic and English, and what the site does with an address that does not exist, at both widths.

## Sub-features

- `lang-switch` switches language on the page the reader is on, keeping the query string.
- `lang-routes` serves Arabic at the bare address and English under `/en`.
- `notfound-404` answers 404 for an unknown route with a readable page.
- `layout-no-overflow` keeps every page inside the viewport at 390.

## How to get to it (user POV)

- Choose `English` in the header strip (on Arabic pages) or `العربية` (on English pages).
- Go to any address that does not exist, for example `/this-page-does-not-exist`.
- Read any page on a phone.

## Driving it with control

Preconditions:

- `control doctor` reports a reachable stack; this feature only reads.

- **Unknown route.** Run `control run language-and-404 --lang both --width both`. The journey opens a missing address in the running language and requires a 404 status.
- **Widths.** The journey then walks the home, catalogue and sign-in pages in that language and requires `scrollWidth` to stay within the width the run asked for.
- **Switch.** `arabic-navigation-stays-arabic` walks the Arabic chrome and checks the address at each step, so a link that leaves the language is caught.

## Gotchas

- Compare overflow against the viewport the run asked for, not `window.innerWidth`: on a phone layout viewport that grows with the content, `innerWidth` grows too and the check can never fire.
- `/ar/...` answers 301 to the bare address; `/en/...` is a rewrite, not a redirect, so the address keeps `/en`.
- The switch carries the query string with it. A switch that drops `?q=` is a real defect and this map has caught it once.
