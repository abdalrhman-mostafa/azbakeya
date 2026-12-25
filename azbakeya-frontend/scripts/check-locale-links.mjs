#!/usr/bin/env node
/**
 * Build guard for the locale link sweep.
 *
 * The site serves Arabic at the bare paths and English under /en, and the middleware rewrites the
 * bare paths to the Arabic pages. So a link written as a literal "/browse" is the Arabic catalogue
 * whatever page it sits on: on an English page it drops the reader into Arabic, and in a component
 * that renders on both it does the same on half the site. This guard fails the build when such a
 * literal appears, so the rule survives the next component someone writes.
 *
 * What counts as a literal internal link:
 *   href="/browse"   href={`/browse`}   router.push("/browse")   redirect("/browse")
 * and the same with a query or a hash ("/browse?page=2"). Interpolated targets (`/books/${id}`) are
 * checked for their literal prefix, which is enough to catch the ones that leave the language.
 *
 * Where a literal is allowed:
 *   - src/app/ar/**      the Arabic pages: bare paths are their own language.
 *   - src/app/** (else)  the English pages: /en/... is right, a bare translated path is the bug.
 *   - src/components/**  both languages: the target must go through hrefFor(locale, ...).
 * A line can opt out with the comment `locale-link-ok` and a reason beside it.
 *
 * Routes that exist only in English (/admin) and non-page targets (/api, /fonts, /covers, /_next)
 * are not translated routes and are left alone.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC = join(ROOT, "src");

// One source for the route list: the helper the site itself uses.
const localesSource = readFileSync(join(SRC, "lib/i18n/locales.ts"), "utf8");
const routesBlock = /TRANSLATED_ROUTES = new Set\(\[([\s\S]*?)\]\)/.exec(localesSource);
const prefixesBlock = /TRANSLATED_PREFIXES = \[([\s\S]*?)\]/.exec(localesSource);
if (!routesBlock || !prefixesBlock) {
  console.error("check-locale-links: could not read TRANSLATED_ROUTES / TRANSLATED_PREFIXES from src/lib/i18n/locales.ts");
  process.exit(2);
}
const TRANSLATED_ROUTES = new Set([...routesBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]));
const TRANSLATED_PREFIXES = [...prefixesBlock[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);

/** Paths that are not pages in either language. */
/**
 * Files that are one language by construction, whatever they are used for: the header line says
 * `locale-links: ar` and every bare path in them is that language's own.
 */
const LANGUAGE_OF_FILE = (text) => {
  const head = text.split("\n").slice(0, 12).join("\n");
  const m = /locale-links:\s*(ar|en)\b/.exec(head);
  return m ? m[1] : null;
};

/**
 * Known offenders that are waiting on someone else's work, so the guard stays honest instead of
 * being loosened. Each entry names the file, the target and why it is still there; delete the entry
 * when the fix lands.
 */
const allowPath = join(ROOT, "scripts/locale-links-allowlist.json");
const ALLOWED = existsSync(allowPath) ? JSON.parse(readFileSync(allowPath, "utf8")) : [];

const NOT_A_PAGE = ["/api", "/fonts", "/covers", "/_next", "/favicon", "/apple-icon", "/icon", "/manifest", "/robots", "/sitemap", "/llms", "/healthz"];

function isTranslatedBare(bare) {
  return TRANSLATED_ROUTES.has(bare) || TRANSLATED_PREFIXES.some((prefix) => bare.startsWith(prefix));
}

/** The bare path of a target: no /en, no /ar, no query, no hash. */
function bareOf(target) {
  const [beforeHash] = target.split("#");
  const [path] = beforeHash.split("?");
  if (path === "/en") return "/";
  if (path.startsWith("/en/")) return path.slice(3);
  if (path === "/ar") return "/";
  if (path.startsWith("/ar/")) return path.slice(3);
  return path;
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (/\.(ts|tsx)$/.test(entry)) yield full;
  }
}

const PATTERNS = [
  // href="/x"  href='/x'  href={`/x`}  href={`/x?y=1`}
  { re: /href=(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/g, group: (m) => m[1] ?? m[2] ?? m[3] },
  // href={`/x${...}`} - the literal prefix before the interpolation. This is how the English
  // catalogue's filter chips pointed at the Arabic one: `/browse${buildQuery(...)}` matched nothing
  // above, so the guard called the tree clean while a chip dropped the reader's language.
  { re: /href=\{`(\/[^`$]*)\$\{/g, group: (m) => m[1] },
  // router.push("/x")  router.replace("/x")  redirect("/x")  permanentRedirect("/x")
  { re: /(?:router\.(?:push|replace)|redirect|permanentRedirect)\(\s*["'`]([^"'`]*)["'`]/g, group: (m) => m[1] },
];

const problems = [];

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file);
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const declared = LANGUAGE_OF_FILE(text);
  const inArabicPages = declared === "ar" || rel.startsWith("src/app/ar/");
  const inEnglishPages = declared === "en" || (rel.startsWith("src/app/") && !inArabicPages);
  const shared = !inArabicPages && !inEnglishPages;

  lines.forEach((line, index) => {
    if (line.includes("locale-link-ok")) return;
    for (const { re, group } of PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(line))) {
        const target = group(match);
        if (!target || !target.startsWith("/")) continue; // external, hash-only, relative
        if (target.startsWith("//")) continue;
        const bare = bareOf(target);
        if (NOT_A_PAGE.some((p) => bare === p || bare.startsWith(`${p}/`) || bare.startsWith(`${p}.`))) continue;
        if (!isTranslatedBare(bare)) continue; // English-only or unknown: no other language to lose
        if (ALLOWED.some((a) => a.file === rel && a.target === target)) continue;

        // A literal handed to the helper is the correct form, not a bug.
        const before = line.slice(0, match.index);
        if (/hrefFor\([^)]*$/.test(before) || /localePath\([^)]*$/.test(before)) continue;

        if (inArabicPages) {
          // An Arabic page must not hand its reader to the English side.
          if (target === "/en" || target.startsWith("/en/")) {
            problems.push({ rel, line: index + 1, target, why: "Arabic page links to the English side" });
          }
          continue;
        }
        if (inEnglishPages) {
          // An English page must carry /en on a translated route.
          if (target !== "/en" && !target.startsWith("/en/")) {
            problems.push({ rel, line: index + 1, target, why: "English page links to a bare (Arabic) path" });
          }
          continue;
        }
        if (shared) {
          problems.push({ rel, line: index + 1, target, why: "component links to a bare path; it needs hrefFor(locale, ...)" });
        }
      }
    }
  });
}

if (problems.length) {
  console.error(`check-locale-links: ${problems.length} link(s) would take the reader out of their language.\n`);
  for (const p of problems) console.error(`  ${p.rel}:${p.line}  ${p.target}  — ${p.why}`);
  console.error("\nFix: hrefFor(locale, path) in components, /en/... on the English pages, bare paths on the Arabic ones.");
  console.error("A deliberate exception gets the comment `locale-link-ok` and a reason on the same line.");
  process.exit(1);
}

console.log(`check-locale-links: clean (${TRANSLATED_ROUTES.size} translated routes, ${TRANSLATED_PREFIXES.length} prefixes).`);
