---
name: verify-azbakeya
description: "Prove a change to Azbakeya works by driving the real site the way a reader or a seller does. Use after changing anything a person can see or press - a page, a form, the Arabic copy, the shelf, search, the header - before saying the change works. Runs the browser journeys in Arabic and English at phone and desktop widths, picks the live site or a local stack itself, and exits non-zero when anything was recorded, not only when a journey threw."
---

# Verifying Azbakeya

Azbakeya is two surfaces that must agree: the Next.js site people use, and the ASP.NET API behind it, over PostgreSQL. The browser journeys in `verify/verify.mjs` drive the site in real Chrome. This skill is the one entry point that runs them, picks the right stack, and says plainly whether the change works.

Do not report a change as working because a test passed, a build was green, or the diff looks right. Report it because a journey drove the page and the page behaved.

## Launch

Read-only journeys need nothing running: they drive the live site at `https://azbakeya.com`, which is his production database, so they must never write.

Journeys that write need a stack of their own:

```
.claude/skills/verify-azbakeya/control launch
```

That builds and starts `compose.prod.yml` with the repo's `.env`, then waits for `http://localhost:3000/health` to answer. Ready means the API answers `/health` **and** the seeder has run. `journeys.yml` in this repo is the reference for the full sequence, migrations then the seeder, and `control launch` stops at the same point. Teardown is `control cleanup`.

The seeded accounts the writing journeys sign in as (`nour.hassan@azbakeya.test`, `karim.mostafa@azbakeya.test`) exist only on a stack the seeder built. Against the live site those journeys cannot run, and `control run` refuses rather than trying.

**Not proven at authoring time:** the authoring environment had no Docker, so `control launch` was never executed. The live half of this skill was proven end to end. The local half is written from `journeys.yml` and the README and stays unverified until someone runs it on a machine with Docker. Do that first if a change needs the writing journeys.

## Doctor

```
.claude/skills/verify-azbakeya/control doctor
```

Read-only. Prints the repo path, node and Chrome, the live site's HTTP status and the commit it is serving (from `/health`), whether a local stack answers, whether Docker exists, and which stack each feature needs. Run it first whenever anything looks off, and before trusting a run: a journey that "passed" against an instance nobody started proves nothing.

The commit line matters. If you are proving a change you just deployed, the commit here must be the one you deployed. If it is not, the deploy has not landed and the run would be testing the previous build.

## Drive

```
.claude/skills/verify-azbakeya/control run <feature> [<feature>...] [--lang both|ar|en] [--width both|390|1440] [--stack auto|live|local]
```

One command, one exit code. It maps each feature to its journeys, and the mapping lives in `control` and nowhere else. It picks the stack: live for anything read-only, local for anything that writes, and it refuses a writing feature against the live site. Then it runs every combination of language and width you asked for, defaulting to both of both.

Each pass is `node verify/verify.mjs` with `ONLY` set to that feature's journeys, `BASE` to the chosen stack, `LANG_UNDER_TEST` to `ar` or `en`, and `RUN` to `desktop` (1440×900) or `mobile` (390×844). The journeys read their addresses and their button labels from that language switch, so the same journey proves the Arabic page and the English page. Arabic is the site at its bare address. English lives under `/en`.

Results are per combination: `verify/results-<width>-<lang>.json`. A run is 0 only when every journey passed **with nothing recorded**. `verify.mjs` exits 1 when any journey threw, failed a check, recorded an issue, logged a console error, threw a page error, or saw a failed request. A journey that passed while a console error was recorded is a failure here, by design. Do not re-run to make it green, and never weaken a journey to make it pass. If a journey fails, the change is unproven until either the code or the journey is corrected for a reason you can state.

Prefer the harness over your own script. The journeys press real buttons and read real pages. A curl of an API is not proof that a person can do the thing.

## Evidence

Every run writes `verify/artifacts/<UTC timestamp>/`:

- `summary.txt`: the features, the stack, the journeys, and each PASS/FAIL line per language and width, with the verdict last.
- `results-<width>-<lang>.json`: what each journey checked, what it recorded, and its notes.
- `*-failed.png`: the screenshot `verify.mjs` takes when a journey throws, copied here so cleanup cannot eat it.

What counts as proof: the journey exercised the real path, through a button a reader presses rather than an internal setter. It captured the action and the resulting state, the drag and where the rail settled, not only the final page. Any side effect was checked from a second, user-facing view. A journey that says PASS with a note about something recorded is not proof. The run's exit code will be non-zero, and the summary will say NOT VERIFIED.

Quote the evidence directory and the verdict line when you report a change. "It works" without them is a claim, not a verification.

## Cleanup

```
.claude/skills/verify-azbakeya/control cleanup
```

Stops the local stack this skill started (`docker compose down` on the repo's compose file) and leaves the evidence where it is. It never kills by process name, and it never deletes `verify/artifacts`. Nothing on the live site is cleaned up because nothing on the live site is written: the read-only journeys leave no rows, and a journey that tried to write would be refused before it ran.

## Helpers

- `control`: the entry point described above. It covers `control doctor`, `control run`, `control report [dir]`, `control cleanup` and `control launch`. It is executable and needs nothing beyond bash, curl, node and the repo.
- `verify/verify.mjs`: the journeys themselves. Read it before adding one: every journey is a `flow(name, fn)` with a `rec` for notes and issues and a `bag` for what the page is allowed to say.
- `features/`: one file per user-facing feature. How to reach it, how to drive it, and what end state proves it. Read the index before driving.
