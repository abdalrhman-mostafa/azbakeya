# The motion pass: transitions.dev, fitted to the six rules

The motion in this site was already specified: one easing set, 220 to 260ms on transform,
colour at 140ms, the spring only for the heart and the toggles, and nothing at all under
`prefers-reduced-motion`. This pass does not replace that. It borrows seven transitions from
[transitions.dev](https://transitions.dev) and retunes each one to the tokens that were already in
`globals.css`, then puts them where the page already had a state change but no motion.

Nothing was pasted from the demo markup: the snippets were read as patterns and rewritten against
the site's own classes, colours and durations.

## What moved, and where

| Pattern | Where | What it does |
| --- | --- | --- |
| Modal open / close | the shared `Modal`, so the contact-seller dialog, the exchange proposal and the ISBN scanner | scale 0.98 to 1 over 220ms on open, 0.99 to 0 over 140ms on close, scrim fades with it |
| Menu dropdown | the header account menu, the notification list | grows out of its own top-right corner, 0.97 to 1 over 200ms, 0.99 out over 130ms |
| Panel reveal | the mobile filter drawer | the drawer still slides; its controls settle in 40ms behind it, 8px of travel and a fade |
| Icon swap | the favourite heart | an outline and a filled heart share one grid cell, so nothing reflows; the one leaving shrinks to 0.7 and blurs, the one arriving springs back |
| Success check | after publishing a listing, after a bulk import, and after an account is created | turns in from 8deg, rises 8px, settles, and the tick draws itself |
| Error state shake | sign-up, sell, and the store and branch forms | 4px each way over 280ms, once per refused submit, never looping |
| Notification badge | the header bell | slides in diagonally and pops on the spring when a count arrives, shrinks away in 160ms when it is read |
| Text states swap | the shelf caption as the shelf settles | the old line leaves upward and the new one arrives from below, 150ms each way, in place |

Skipped on purpose: avatar group (no avatars in this design), card resize (cards do not resize
here), and page side-by-side (it fights the App Router's own navigation).

## The rule, kept

- **Transform and opacity only.** No layout, no shadow, no size.
- **One easing set, one duration scale.** Every duration above is a token: 130 to 140ms to leave,
  200 to 260ms to arrive, 280ms for the shake.
- **Filter is now a named exception, and a narrow one.** Four of the transitions use a 2px blur.
  The rule in `globals.css` said nothing animates filter; it now says a 2px blur on an icon-sized
  element is allowed, and nothing else: never a surface, never a line of type. The heart, the
  check and the badge dot are 15 to 22px. The shelf caption swaps without a blur for that reason.
- **Text never enters.** The caption swap is a state change in place, not text arriving on a page.
- **`prefers-reduced-motion`.** The global rule already flattens every duration; the check and the
  badge also jump straight to their resting state, and `useShake` and the caption swap skip their
  animation entirely, so nothing can be left invisible or stuck mid-move.

## The code

- `src/lib/motion.ts`: `usePresence` (keeps a surface mounted for its exit, and paints its start
  state for one frame before it opens), `useShake` (one shake per failed submit, restarted
  properly), and `reducedMotion`.
- `src/components/SwapText.tsx`: the three-phase text swap.
- `src/app/globals.css`: the eight patterns, under "the transitions pass".

## Verified

Lint, type check and a production build pass. Each place was opened in Chrome and measured frame
by frame, not just screenshotted:

- the dialog runs 0.98 to 1 over 220ms, and is out of the DOM 140ms after Escape;
- the menu grows from `240px 0px` (its top-right corner) and leaves in 130ms;
- the drawer's controls go from opacity 0 to 1 behind the slide, with no blur on the surface;
- the heart cross-fades 1 to 0 and 0 to 1 with the spring overshoot, in one grid cell;
- the shake traces 0, +3.7, -3.3, +1.7, 0 over 280ms, once;
- the check draws and settles to a full tick, and the caption swaps and settles on the new book;
- with reduced motion on, the dialog, the drawer and the shake are all instant.
