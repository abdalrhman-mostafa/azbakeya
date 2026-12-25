#!/usr/bin/env node
/**
 * Build guard for the dictionary keys the site asks for.
 *
 * The dictionary is the only place a user-facing word lives, and it has two tables. A key that only
 * exists in English comes back in English on the Arabic page, and a key that does not exist at all
 * comes back as the key itself, so the page prints "status.Something" where a reader expected a
 * word. Both have shipped here: the reserved banner printed a bare lowercase "reserved", the
 * favourites line printed an English "sold" inside an Arabic sentence, and the admin console
 * printed the database's "HIDDEN_UNDER_REVIEW".
 *
 * The cause both times was the same shape: the key was built by interpolation and the result cast,
 *
 *     tr(`status.${book.status}` as StringId)
 *     t(locale, `xch.status.${status}` as StringId)
 *     STATUS_WORDS[listing.status] ?? listing.status
 *
 * which compiles whatever the status is, and silently prints something that is not a word. A cast
 * turns a missing line into a rendering bug instead of a build error.
 *
 * What this guard fails on:
 *   1. a template literal used as a dictionary key   -> build the key from a map, not a template
 *   2. a literal key that does not exist in English  -> a typo, or a key that was never added
 *   3. a literal key that exists in English only     -> the Arabic page would print English
 *   4. a status-looking value printed as its own fallback (`?? listing.status`, `: report.status`)
 *
 * Where a violation is allowed: scripts/dictionary-keys-allowlist.json, one entry per line, each
 * with a reason and the commit that will remove it. An entry that no longer matches anything fails
 * the check too, so the list cannot quietly rot.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "src");
const DICT = join(SRC, "lib/i18n/dictionary.ts");
const ALLOWLIST = join(ROOT, "scripts/dictionary-keys-allowlist.json");

const source = readFileSync(DICT, "utf8");
const lines = source.split("\n");
const arStart = lines.findIndex((line) => /^  ar: \{/.test(line));
if (arStart < 0) {
  console.error("check-dictionary-keys: could not find the ar table in src/lib/i18n/dictionary.ts");
  process.exit(2);
}
const keyOf = (line) => {
  const m = /^\s{4}"([^"]+)":/.exec(line);
  return m ? m[1] : null;
};
const en = new Set();
const ar = new Set();
lines.forEach((line, index) => {
  const key = keyOf(line);
  if (!key) return;
  (index < arStart ? en : ar).add(key);
});
if (!en.size || !ar.size) {
  console.error("check-dictionary-keys: the dictionary parsed as empty, so this guard proves nothing");
  process.exit(2);
}

// The admin console is English and left to right by the operator's decision, so its own lines are
// written in English only and their missing Arabic is not a gap. Everything outside this namespace
// has to exist in both tables.
const ADMIN_ONLY = /^adm\./;

const allow = existsSync(ALLOWLIST) ? JSON.parse(readFileSync(ALLOWLIST, "utf8")) : [];
const used = new Set();

function allowed(file, rule, detail) {
  const hit = allow.find(
    (entry) => entry.file === file && entry.rule === rule && (detail === undefined || entry.detail === detail),
  );
  if (!hit) return false;
  used.add(hit);
  return true;
}

/** Every file the site renders from. */
function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name) && full !== DICT) {
      out.push(full);
    }
  }
  return out;
}

const problems = [];

// 1. A dictionary key built from a template literal. The cast beside it is what makes it compile.
const TEMPLATE_KEY = /\b(?:t|tr|has)\(\s*[^)]*?`[^`]*\$\{/;
// 4. A status-shaped value printed as its own fallback, which is the raw column reaching the page.
const RAW_FALLBACK = /\?\?\s*(?:[A-Za-z_$][\w$]*\.)*(?:listing|report|proposal|reservation|book)\.status\b|:\s*(?:[A-Za-z_$][\w$]*\.)*(?:report|listing|proposal|reservation|book)\.status\s*[,}]/;

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file);
  const text = readFileSync(file, "utf8");
  text.split("\n").forEach((line, index) => {
    const where = `${rel}:${index + 1}`;
    // A comment that quotes the shape it forbids is documentation, not a call site.
    if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
    if (TEMPLATE_KEY.test(line) && !allowed(rel, "template-key", line.trim())) {
      problems.push({
        where,
        rule: "template-key",
        line: line.trim(),
        fix: "build the key from a map keyed by the status type (Record<Status, StringId>) instead of a template literal cast to StringId",
      });
    }
    if (RAW_FALLBACK.test(line) && !allowed(rel, "raw-fallback", line.trim())) {
      problems.push({
        where,
        rule: "raw-fallback",
        line: line.trim(),
        fix: "map the status through a Record<Status, StringId>; a fallback prints the database's spelling to a reader",
      });
    }
    // 2 and 3. Literal keys, which can be checked against both tables.
    for (const m of line.matchAll(/\b(?:t|tr|has)\(\s*(?:[A-Za-z_$][\w$]*\s*,\s*)?"([^"]+)"\s*\)/g)) {
      const key = m[1];
      if (!key.includes(".")) continue; // not a dictionary id
      if (!en.has(key)) {
        if (!allowed(rel, "unknown-key", key)) {
          problems.push({ where, rule: "unknown-key", line: line.trim(), fix: `add "${key}" to the English table, or fix the spelling` });
        }
      } else if (!ar.has(key) && !ADMIN_ONLY.test(key)) {
        if (!allowed(rel, "missing-arabic", key)) {
          problems.push({ where, rule: "missing-arabic", line: line.trim(), fix: `add "${key}" to the Arabic table; without it the Arabic page prints the English line` });
        }
      }
    }
  });
}

// 5. A key named by the value -> word maps must exist in both tables. The maps are typed by the
// API's unions, so this is where a value the backend can send is proven to have a word.
const WORDS = join(SRC, "lib/i18n/words.ts");
if (existsSync(WORDS)) {
  const rel = relative(ROOT, WORDS);
  readFileSync(WORDS, "utf8").split("\n").forEach((line, index) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
    const m = /^\s*[A-Za-z]+:\s*"([^"]+)",/.exec(line);
    if (!m) return;
    const key = m[1];
    const where = `${rel}:${index + 1}`;
    if (!en.has(key)) {
      problems.push({ where, rule: "unknown-key", line: line.trim(), fix: `add "${key}" to the English table` });
    } else if (!ar.has(key) && !allowed(rel, "missing-arabic", key)) {
      problems.push({ where, rule: "missing-arabic", line: line.trim(), fix: `add "${key}" to the Arabic table, or list it in the allowlist with the copy decision it is waiting on` });
    }
  });
}

const unused = allow.filter((entry) => !used.has(entry));
for (const entry of unused) {
  problems.push({
    where: entry.file,
    rule: "stale-allowlist",
    line: entry.detail ?? entry.rule,
    fix: "this allowlist entry no longer matches anything: remove it from scripts/dictionary-keys-allowlist.json",
  });
}

if (problems.length) {
  console.error(`check-dictionary-keys: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n`);
  for (const problem of problems) {
    console.error(`  ${problem.where}  [${problem.rule}]`);
    console.error(`    ${problem.line.slice(0, 160)}`);
    console.error(`    -> ${problem.fix}\n`);
  }
  console.error("A user-facing word comes from src/lib/i18n/dictionary.ts, in both tables. If a key");
  console.error("depends on a status or another API value, put it in a map typed by that value so a");
  console.error("new value cannot compile without a word.");
  process.exit(1);
}

console.log(`check-dictionary-keys: ${en.size} keys in both tables, nothing asked for that is missing`);
