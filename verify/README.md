# verify/ — driving Azbakeya like a user

A small, checked-in way to prove the site works before a release. It is not a test suite:
it launches the real app, drives it in real Chrome the way a buyer or seller would, and
writes down what broke.

## What it needs

- The stack from `../RUN.md` running: PostgreSQL 16, the API in Development on
  `http://127.0.0.1:5080` (migrated and seeded), the frontend built with
  `API_ORIGIN=http://127.0.0.1:5080` and served on `http://localhost:3000`.
- The seeded accounts (password in `../RUN.md`): `nour.hassan@azbakeya.test`,
  `karim.mostafa@azbakeya.test`, `hello@azbakeya.test`, `yasmin.ashraf@azbakeya.test`.
- Google Chrome at `/usr/bin/google-chrome`, and `playwright-core` from the frontend's
  `node_modules` (already a dev dependency).

## Run it

```bash
cd verify
node verify.mjs                 # desktop, 1440x900
RUN=mobile node verify.mjs      # 390x844 phone
```

It prints one line per journey (`PASS`/`FAIL` plus notes), writes `results-<run>.json`,
and puts a screenshot of every failed step in `shots/`. Evidence survives the run; the
script never deletes it.

Exit code is 0 only when every journey passed with no console errors, no failed requests
and no recorded issues.

## What it covers

`FEATURE-MAP.md` lists the product's user-facing features, how to reach each one, and what
observable end state proves it works. `verify.mjs` drives the journeys listed there as
"in the harness"; the rest are driven by hand from the map, which is the point of a map.

## House rules the harness follows

- Every journey starts from a fresh browser context, so a leftover session cannot make a
  broken flow look green.
- A journey asserts on what the user sees (the page text, the state after the action) and
  on the API's own answers, never on a component's internals.
- Screenshots are taken of the action and of the result, not only of the last screen.
- The seeded data is read, not rewritten, except where a journey needs to create
  something: the listing it publishes and the sheet it imports are new rows with a
  unique title, and the message it sends says it is a verification message.
