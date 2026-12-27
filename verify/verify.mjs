// Drives Azbakeya in real Chrome the way a buyer or a seller would, and writes down what broke.
// See README.md for what has to be running first. Evidence lands in ./shots, results in
// ./results-<run>.json. Exit code 0 means every journey passed with nothing recorded against it.
import fs from 'node:fs';
import { chromium } from '../azbakeya-frontend/node_modules/playwright-core/index.mjs';

const BASE = process.env.BASE || 'http://localhost:3000';
const RUN = process.env.RUN || 'desktop';
const VP = RUN === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
// Every journey that matters runs in both languages, at both widths: LANG_UNDER_TEST picks which
// language this pass walks, and the journeys read their addresses and labels from L. Arabic is the
// site at its bare address; English lives under /en.
const LANG = (process.env.LANG_UNDER_TEST || 'en').toLowerCase() === 'ar' ? 'ar' : 'en';
const AR = LANG === 'ar';
const L = {
  home: AR ? '/' : '/en',
  browse: AR ? '/browse' : '/en/browse',
  login: AR ? '/login' : '/en/login',
  book: id => `${AR ? '' : '/en'}/books/${id}`,
  missing: AR ? '/this-page-does-not-exist' : '/en/this-page-does-not-exist',
};
// Labels a journey presses, in both languages, so one journey proves both.
const SAY = {
  contactSeller: /Contact Seller|تواصل مع صاحب الكتاب/i,
  contactDialog: /Sign in|تسجيل الدخول|Message on Azbakeya|أرسل رسالة على أزبكية/i,
  shelfPrev: /Previous books|الكتب السابقة/,
  shelfNext: /More books|كتب أخرى/,
};
const PASS_WORD = 'Azbakeya2026';
const FIX = new URL('./fixtures/', import.meta.url).pathname;
const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const results = [];
const fail = m => { throw new Error(m); };
const flat = s => s.replace(/\s+/g, ' ');
const titleCase = s => s.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const text = async page => flat(await page.locator('body').innerText());

async function flow(name, fn) {
  // ONLY=name,name runs just those journeys while a new one is being written, so a five second fix
  // does not cost a five minute suite. Unset it for a real run: the loop still covers everything.
  if (process.env.ONLY && !process.env.ONLY.split(',').map(v => v.trim()).includes(name)) return;
  const bag = { console: [], pageerrors: [], failed: [], http: [], anon: false, expect: [] };
  const context = await browser.newContext({ viewport: VP, isMobile: RUN === 'mobile', hasTouch: RUN === 'mobile' });
  const page = await context.newPage();
  page.on('console', m => {
    if (m.type() !== 'error') return;
    if (bag.anon && /status of 401/.test(m.text())) return; // guest session probe
    // A cover the catalogue cannot find answers 404 by design (covers.ts), and the browser logs that
    // as a console error with no URL in the text. The response handler below already ignores those
    // requests and records every other 404 with its path, so the bare resource message is noise.
    if (/^Failed to load resource: the server responded with a status of 404/.test(m.text())) return;
    // Same shape for a refusal a journey asked for on purpose (the photo reader with no key): the
    // browser logs the status with no URL, and the journey already asserts the answer it got.
    if (bag.expect.includes(503) && /status of 503/.test(m.text())) return;
    bag.console.push(m.text().slice(0, 200));
  });
  page.on('pageerror', e => bag.pageerrors.push(String(e).slice(0, 200)));
  page.on('requestfailed', r => {
    if (/favicon|wa\.me|facebook\.com|instagram\.com|openlibrary|google\.com\/books/.test(r.url())) return;
    // A request the browser cancelled because the journey navigated away is not a defect: a cover
    // image still in flight when the page changes is exactly what ERR_ABORTED means.
    if ((r.failure()?.errorText ?? '') === 'net::ERR_ABORTED') return;
    bag.failed.push(r.url().slice(0, 120));
  });
  page.on('response', r => {
    if (r.status() < 400) return;
    const u = r.url();
    // A journey that means to ask for something the API refuses says so, and the answer it gets is
    // checked inside that journey. Everything else still counts as a broken request.
    if (bag.expect.includes(r.status())) return;
    if (bag.anon && r.status() === 401 && /\/api\/(auth\/me|favorites|notifications)/.test(u)) return;
    // A cover the site could not find is the documented fallback path, not a broken request.
    if (/\/covers\//.test(u)) return;
    // The journeys that prove a refusal get one on purpose: a wrong password answers 401 and the
    // photo reader with no key answers 503. Both are asserted where they happen.
    if (r.status() === 401 && /\/api\/auth\/login$/.test(u)) return;
    if (r.status() === 503 && /\/api\/listings\/photo-scan$/.test(u)) return;
    bag.http.push(r.status() + ' ' + u.replace(BASE, ''));
  });
  const rec = { flow: name, ok: false, notes: [], issues: [] };
  const t0 = Date.now();
  try { await fn(page, rec, bag); rec.ok = true; }
  catch (e) {
    rec.notes.push('FAILED: ' + String(e.message || e).slice(0, 600));
    try { await page.screenshot({ path: `${SHOTS}/${RUN}-${name}-failed.png` }); } catch {}
  }
  rec.ms = Date.now() - t0;
  Object.assign(rec, { console: [...new Set(bag.console)].slice(0, 5), pageerrors: [...new Set(bag.pageerrors)].slice(0, 3), failed: [...new Set(bag.failed)].slice(0, 3), http: [...new Set(bag.http)].slice(0, 5) });
  results.push(rec);
  fs.writeFileSync(new URL(`./results-${RUN}-${LANG}.json`, import.meta.url), JSON.stringify(results, null, 1));
  console.log(`${rec.ok ? 'PASS' : 'FAIL'} ${name} (${rec.ms}ms) ${rec.notes.join(' ; ')}`);
  await context.close();
}

async function genreId(page, name) {
  const genres = await (await page.request.get(BASE + '/api/genres')).json();
  return (genres.items || []).find(g => g.nameEn.toLowerCase() === name.toLowerCase())?.id ?? 0;
}

async function signIn(page, email = 'nour.hassan@azbakeya.test') {
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.fill('input[name=email]', email);
  await page.fill('input[name=password]', PASS_WORD);
  await Promise.all([page.waitForLoadState('networkidle').catch(() => {}), page.click('button[type=submit]')]);
  await page.waitForTimeout(1200);
}

// A throwaway listing for a journey that has to press a destructive button: it belongs to the
// signed-in account, it is titled as verification data, and the journey is the only thing that
// ever looks at it.
async function createDisposableListing(page, title, listingType = 'SALE') {
  const csrf = (await (await page.request.get(BASE + '/api/auth/csrf')).json()).csrfToken;
  const districts = (await (await page.request.get(BASE + '/api/locations/districts')).json()).items;
  const place = districts[0];
  const response = await page.request.post(BASE + '/api/listings', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      title,
      author: 'Verification Author',
      language: 'ar',
      genreId: 1,
      governorateId: place.governorateId,
      districtId: place.id,
      listingType,
      condition: 'GOOD',
      priceEgp: listingType === 'SALE' ? 60 : undefined,
      quantity: 1,
      sourceMethod: 'PHOTO_MANUAL',
    },
  });
  if (response.status() !== 201) fail('could not create the disposable listing ' + title + ': ' + response.status());
  const createdId = (await response.json()).listing.id;
  // A listing is born a draft, so it is published the way the site publishes one.
  const published = await page.request.post(BASE + '/api/listings/' + createdId + '/status', {
    headers: { 'X-CSRF-Token': csrf },
    data: { status: 'ACTIVE' },
  });
  if (published.status() !== 200) fail('could not publish the disposable listing ' + title + ': ' + published.status());
  return createdId;
}

// Signing out the way a browser does it: drop the session cookie. The menu's own Sign out button
// is driven by the login-logout journey, so this is only for switching between two seeded accounts.
async function switchTo(page, email) {
  await page.context().clearCookies();
  await signIn(page, email);
}

// The first exchangeable listing that belongs to someone else, so a proposal on it is legal.
async function otherSellersExchangeListing(page, ownerId) {
  const all = await (await page.request.get(BASE + '/api/listings?pageSize=60')).json();
  const pick = (all.items || []).find(i => i.sellerId !== ownerId && (i.listingType === 'EXCHANGE' || i.listingType === 'BOTH'));
  if (!pick) fail('no exchangeable listing owned by someone else in the seed');
  return pick;
}

async function myId(page) {
  const me = await (await page.request.get(BASE + '/api/auth/me')).json();
  return me && me.user ? me.user.id : '';
}

// The first listing a visitor sees, so the journeys do not hardcode an id from one seed run.
async function firstListing(page, kind = 'any') {
  const all = await (await page.request.get(BASE + '/api/listings?pageSize=60')).json();
  const items = all.items || [];
  const pick = kind === 'exchange'
    ? items.find(i => i.listingType === 'EXCHANGE' || i.listingType === 'BOTH')
    : items[0];
  if (!pick) fail('no listing in the seed to drive: is the database seeded?');
  return pick;
}

await flow('covers-fit-and-read-the-right-way', async (page, rec) => {
  // A cover plate carries the book's own title, which can be Arabic, Latin, or Arabic with a
  // number or an ISBN inside it. Two things must hold for every plate on the page: the text stays
  // inside the plate, and a title that starts in Arabic is laid out right to left.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);

  const report = await page.evaluate(() => {
    const overflow = [];
    const direction = [];
    for (const plate of document.querySelectorAll('.plate')) {
      const box = plate.getBoundingClientRect();
      for (const el of plate.querySelectorAll('p')) {
        const text = (el.textContent ?? '').trim();
        if (!text) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)) {
          overflow.push(text.slice(0, 28));
        }
        if (/[\u0600-\u06FF]/.test(text[0] ?? '') && getComputedStyle(el).direction !== 'rtl') {
          direction.push(text.slice(0, 28));
        }
      }
    }
    return { overflow: overflow.slice(0, 4), direction: direction.slice(0, 4) };
  });

  report.overflow.forEach((title) => rec.issues.push(`a cover title runs outside its plate: ${title}`));
  report.direction.forEach((title) => rec.issues.push(`an Arabic cover title is laid out left to right: ${title}`));
  rec.notes.push('every cover plate keeps its title inside the plate, and Arabic titles read right to left');
});

await flow('home', async (page, rec, bag) => {
  bag.anon = true;
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  const cards = await page.locator('a[href^="/books/"]').count();
  rec.notes.push(`listing cards: ${cards}`);
  if (cards < 4) fail('the home page shows fewer than four listings');
});

await flow('browse-filters-and-search', async (page, rec, bag) => {
  bag.anon = true;
  // The chips are the genre filter's entry point in both languages: uppercase Latin on the English
  // catalogue, Arabic on the Arabic one.
  await page.goto(BASE + L.browse, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const chipPattern = AR ? /^[\u0600-\u06FF][\u0600-\u06FF &]+ \d+$/ : /^[A-Z][A-Z &]+ \d+$/;
  const chips = () => page.locator('button').evaluateAll((bs, re) => bs
    .map(b => b.innerText.replace(/\s+/g, ' ').trim())
    .filter(t => new RegExp(re).test(t)), chipPattern.source);
  // The English catalogue links its books under /en, so the cards are found by the part of the
  // address that does not move rather than by the prefix that does.
  const before = await page.locator('a[href*="/books/"]').count();
  const genres = await chips();
  if (!genres.length) fail('no genre chips on ' + L.browse);
  // The chips are the genre filter's entry point; the filter itself is the genre query the chip
  // writes, so this drives the same path without depending on which copy of the chip is on screen.
  const genre = genres[0].replace(/ \d+$/, '');
  const expected = Number(genres[0].match(/(\d+)$/)[1]);
  // The address carries the genre's English name whichever language the chip was written in, so the
  // Arabic chip is translated through the same catalogue the API serves.
  const catalogue = await (await page.request.get(BASE + '/api/genres')).json();
  const entry = (catalogue.items || []).find(g => [g.nameEn, g.nameAr].some(n => (n || '').toLowerCase() === genre.toLowerCase()));
  const queryName = entry ? entry.nameEn : titleCase(genre);
  await page.goto(BASE + L.browse + '?genre=' + encodeURIComponent(queryName), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const after = await page.locator('a[href*="/books/"]').count();
  // A page holds eight cards, so the count that proves the filter is the catalogue's total for the
  // genre, which is what the chip itself counted.
  const filtered = await (await page.request.get(BASE + '/api/listings?genreId=' + (entry ? entry.id : await genreId(page, genre)) + '&pageSize=1')).json();
  rec.notes.push(`${genre} chip says ${expected}, the API counts ${filtered.total} (unfiltered page showed ${before})`);
  if (after === 0) rec.issues.push('filtering by a genre that has listings showed none');
  if (filtered.total !== expected) rec.issues.push(`the ${genre} chip says ${expected} but the catalogue holds ${filtered.total}`);
  const search = page.locator('input[type=search]').first();
  await search.fill('1984');
  await search.press('Enter');
  await page.waitForTimeout(2000);
  const body = await text(page);
  rec.notes.push('search 1984: ' + (page.url().replace(BASE, '')));
  if (!/1984/.test(body)) fail('searching for 1984 returned no result');
});

await flow('listing-detail-and-contact', async (page, rec, bag) => {
  bag.anon = true;
  const listing = await firstListing(page);
  // The same journey in either language: the button it presses is named in SAY, so the Arabic page
  // proves the same thing the English one does.
  await page.goto(BASE + L.book(listing.id), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const body = await text(page);
  // The page collapses runs of spaces and the API does not, so the title is compared the way a
  // reader sees it rather than byte for byte.
  if (!body.includes(flat(listing.title).slice(0, 12))) fail('the listing page does not show its title');
  // A seller who never set a district falls back to the listing's governorate on purpose, so this is
  // a note, not a failure: the seeded sellers do carry a district and the card shows their place.
  if (/Cairo · Joined/.test(body)) rec.notes.push('seller card used the listing place fallback');
  await page.getByRole('button', { name: SAY.contactSeller }).first().click();
  await page.waitForTimeout(800);
  const dialog = flat(await page.locator('[role=dialog]').first().innerText());
  rec.notes.push('contact dialog: ' + dialog.slice(0, 90));
  if (!SAY.contactDialog.test(dialog)) fail('the contact dialog offers no way to reach the seller');
});

await flow('seller-profile-and-unknown-seller', async (page, rec, bag) => {
  bag.anon = true;
  const listing = await firstListing(page);
  const seller = await (await page.request.get(`${BASE}/api/listings/${listing.id}`)).json();
  const sellerId = seller.listing.sellerId;
  await page.goto(`${BASE}/sellers/${sellerId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const body = await text(page);
  rec.notes.push('seller page: ' + body.slice(60, 160));
  if (/, · Joined/.test(body)) rec.issues.push('the seller page prints an empty place as ", · Joined"');
  bag.expect.push(404);
  const unknown = await page.goto(`${BASE}/sellers/1`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  rec.notes.push('unknown seller status: ' + unknown.status());
  if (unknown.status() !== 404) rec.issues.push('a seller id that does not exist does not answer 404');
});

await flow('register-validation', async (page, rec, bag) => {
  bag.anon = true;
  await page.goto(BASE + '/register', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /CREATE ACCOUNT/i }).first().click();
  await page.waitForTimeout(800);
  const errors = (await page.locator('[role=alert]').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
  rec.notes.push('errors: ' + errors.slice(0, 120));
  if (!/Enter your full name/.test(errors)) fail('an empty registration form reports nothing');
  if (!page.url().includes('/register')) fail('an empty registration form navigated away');
});

await flow('login-logout', async (page, rec, bag) => {
  bag.anon = true;
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.fill('input[name=email]', 'nour.hassan@azbakeya.test');
  await page.fill('input[name=password]', 'definitely-wrong-1');
  await page.getByRole('button', { name: /SIGN IN/i }).first().click();
  await page.waitForTimeout(1800);
  const wrong = await text(page);
  if (!/incorrect/i.test(wrong)) fail('a wrong password is not reported');
  await page.fill('input[name=password]', PASS_WORD);
  await page.getByRole('button', { name: /SIGN IN/i }).first().click();
  await page.waitForTimeout(2200);
  if (!/My listings|My profile/.test(await text(page))) fail('signing in with the right password did not reach the dashboard');
  const menu = page.locator('header button').filter({ hasText: /\S/ }).last();
  if (await menu.count()) {
    await menu.click(); await page.waitForTimeout(600);
    const item = page.getByRole('menuitem', { name: /Sign out/i }).or(page.getByRole('button', { name: /Sign out/i })).first();
    if (await item.count()) { await item.click(); await page.waitForTimeout(1800); rec.notes.push('signed out to ' + page.url().replace(BASE, '')); }
    else rec.issues.push('the account menu has no Sign out item');
  }
});

await flow('forgot-password', async (page, rec, bag) => {
  bag.anon = true;
  for (const address of ['nour.hassan@azbakeya.test', 'nobody.at.all@azbakeya.test']) {
    await page.goto(BASE + '/forgot-password', { waitUntil: 'domcontentloaded' });
    await page.fill('input[name=email]', address);
    await page.getByRole('button', { name: /SEND|RESET/i }).first().click();
    await page.waitForTimeout(1800);
    rec.notes.push(address.split('@')[0] + ': ' + (await text(page)).slice(160, 260));
  }
});

await flow('sell-publish-and-edit', async (page, rec, bag) => {
  await signIn(page);
  await page.goto(BASE + '/sell', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /PUBLISH LISTING/i }).first().click();
  await page.waitForTimeout(1200);
  const summary = await text(page);
  if (!/needs? fixing|Describe the copy|Enter/i.test(summary)) fail('publishing an empty form says nothing about what is missing');
  const title = 'Verify ' + Date.now();
  await page.fill('input[name=title]', title);
  await page.fill('input[name=author]', 'Verification Author');
  await page.fill('textarea[name=description]', 'Copy used by verify/verify.mjs.');
  await page.fill('input[name=quantity]', '1');
  await page.selectOption('select[name=genre]', { index: 1 });
  await page.locator('button', { hasText: /^Good$/ }).first().click();
  await page.locator('button', { hasText: /^For Sale$/ }).first().click();
  await page.fill('input[name=price]', '75');
  await page.selectOption('select[name=governorate]', { index: 1 });
  await page.waitForTimeout(700);
  await page.selectOption('select[name=district]', { index: 1 });
  await page.setInputFiles('input[type=file]', [FIX + 'photo1.png', FIX + 'photo2.png']);
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: /PUBLISH LISTING/i }).first().click();
  await page.waitForTimeout(4500);
  // Publishing answers with a success card on the same URL, not a redirect: the form is replaced by
  // "Listing published". The listing itself is reached from the dashboard.
  const done = await text(page);
  if (!/Listing published/.test(done)) fail('publishing showed no confirmation: ' + done.slice(0, 160));
  const dashboard = await (await page.request.get(BASE + '/api/listings?pageSize=5')).json();
  const id = (dashboard.items || []).find(i => i.title === title)?.id;
  if (!id) fail('the published listing is not in the catalogue');
  await page.goto(BASE + '/books/' + id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const body = await text(page);
  if (!/75\s*EGP/.test(body)) fail('the published listing does not show the price that was set');
  const photos = await page.locator('main img').evaluateAll(is => is.map(i => i.getAttribute('src') || '').filter(s => /uploads|https?:/.test(s)));
  if (!photos.length) rec.issues.push('the published listing shows no photo');
  rec.notes.push('published ' + id);
  await page.goto(`${BASE}/sell?id=${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  if ((await page.inputValue('input[name=title]')) !== title) fail('the edit form did not load the listing');
  await page.fill('input[name=price]', '88');
  await page.getByRole('button', { name: /SAVE/i }).first().click();
  await page.waitForTimeout(2500);
  await page.goto(BASE + '/books/' + id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  if (!/88\s*EGP/.test(await text(page))) fail('the edited price is not on the listing');
});

await flow('sell-edit-refused-to-a-non-owner', async (page, rec, bag) => {
  await signIn(page, 'karim.mostafa@azbakeya.test');
  const other = await firstListing(page);
  await page.goto(`${BASE}/sell?id=${other.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  if (await page.locator('input[name=title]').count()) rec.issues.push('a non-owner gets the edit form for someone else listing');
  rec.notes.push('non-owner page: ' + (await text(page)).slice(60, 140));
});

await flow('favourites', async (page, rec, bag) => {
  await signIn(page);
  const listing = await firstListing(page);
  await page.goto(BASE + '/books/' + listing.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const heart = page.getByRole('button', { name: /favorite|saved/i }).first();
  if (!(await heart.count())) fail('no favourite button on the listing');
  if (!/saved/i.test(await heart.innerText())) { await heart.click(); await page.waitForTimeout(1800); }
  await page.goto(BASE + '/favorites', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const cards = await page.locator('a[href^="/books/"]').count();
  rec.notes.push('favourites: ' + cards);
  if (!cards) fail('the favourite did not appear on /favorites');
});

await flow('messages', async (page, rec, bag) => {
  await signIn(page);
  await page.goto(BASE + '/messages', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  const message = 'Verification message ' + Date.now();
  await page.fill('textarea[placeholder*="message" i]', message);
  await page.getByRole('button', { name: /^Send$/i }).first().click();
  await page.waitForTimeout(2200);
  if (!(await text(page)).includes(message)) fail('the sent message is not in the thread');
});

await flow('exchange-proposal', async (page, rec, bag) => {
  await signIn(page);
  const listing = await firstListing(page, 'exchange');
  await page.goto(BASE + '/books/' + listing.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const propose = page.getByRole('button', { name: /Propose an Exchange/i }).first();
  if (!(await propose.count())) fail('an exchangeable listing has no Propose an Exchange button');
  await propose.click();
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: /Send Exchange Proposal/i }).first().click();
  await page.waitForTimeout(2500);
  const dialog = flat(await page.locator('[role=dialog]').first().innerText());
  if (!/Proposal sent/i.test(dialog)) fail('the proposal was not confirmed');
  await page.goto(BASE + '/exchanges', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  rec.notes.push('exchanges page: ' + (await text(page)).slice(60, 130));
});

await flow('bulk-sheet-import', async (page, rec, bag) => {
  await signIn(page);
  await page.goto(BASE + '/sell/bulk', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const template = await page.request.get(BASE + '/api/listings/bulk/template');
  if (template.status() !== 200) fail('the template does not download');
  await page.setInputFiles('input[type=file]', FIX + 'good.csv');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /CHECK THE SHEET/i }).first().click();
  await page.waitForTimeout(3000);
  const preview = await text(page);
  const importBtn = page.locator('button', { hasText: /^IMPORT \d+ LISTINGS?$/ }).first();
  const label = await importBtn.innerText().catch(() => '');
  rec.notes.push('preview: ' + label + ' | ' + preview.slice(preview.indexOf('rows will be imported'), preview.indexOf('rows will be imported') + 60));
  if (/IMPORT 0/.test(label)) rec.issues.push('a valid sheet imported no rows: ' + preview.slice(preview.indexOf('LINE'), preview.indexOf('LINE') + 200));
  await page.goto(BASE + '/sell/bulk', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.setInputFiles('input[type=file]', FIX + 'bad.csv');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: /CHECK THE SHEET/i }).first().click();
  await page.waitForTimeout(2500);
  const bad = await text(page);
  if (!/IMPORT 0/.test(bad)) rec.issues.push('a sheet with a bad price was offered for import');
});

await flow('isbn-lookup-when-the-book-service-is-down', async (page, rec, bag) => {
  await signIn(page);
  // The book service is not ours, so the journey replaces the route instead of waiting for a real
  // outage. What it checks is what a seller sees: the form tells them to type the details, and the
  // request is not a gateway error the browser records as broken.
  await page.route('**/isbn/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        unavailable: true,
        error: 'The book lookup did not answer. Type the details, or try the scan again.',
      }),
    }),
  );
  await page.goto(BASE + '/sell', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.fill('#sell-isbn', '9780140449136');
  await page.getByRole('button', { name: /^LOOK UP$/i }).first().click();
  await page.waitForTimeout(1500);
  const body = await text(page);
  const at = body.indexOf('The book lookup');
  rec.notes.push('after a failed lookup: ' + (at >= 0 ? body.slice(at, at + 90) : 'no message'));
  if (!/The book lookup did not answer/.test(body)) {
    rec.issues.push('the sell form does not tell the seller the book lookup failed');
  }
  if (/Bad Gateway|502/.test(body)) rec.issues.push('a failed lookup is reported as a gateway error');

  // The sheet import uses the same lookup, and a book service that is down must not stop it.
  await page.goto(BASE + '/sell/bulk', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.setInputFiles('input[type=file]', FIX + 'good.csv');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /CHECK THE SHEET/i }).first().click();
  await page.waitForTimeout(3000);
  const importBtn = page.locator('button', { hasText: /^IMPORT \d+ LISTINGS?$/ }).first();
  const label = await importBtn.innerText().catch(() => '');
  rec.notes.push('sheet import with the lookup down: ' + label);
  if (/IMPORT 0/.test(label)) rec.issues.push('a lookup that could not answer stopped a valid sheet importing');
});

await flow('photo-page-without-a-vision-key', async (page, rec, bag) => {
  bag.expect.push(503);
  await signIn(page);
  await page.goto(BASE + '/sell/photo', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.setInputFiles('input[type=file]', FIX + 'photo1.png');
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: /READ THE SHELF/i }).first().click();
  await page.waitForTimeout(3000);
  const body = await text(page);
  rec.notes.push('after reading: ' + body.slice(body.indexOf('The photos'), body.indexOf('The photos') + 160));
  if (!/not switched on|not configured|no key|unavailable/i.test(body)) rec.issues.push('the photo page says nothing when the vision key is missing');
});

await flow('dashboard-and-store', async (page, rec, bag) => {
  await signIn(page);
  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  const body = await text(page);
  if (!/My listings/.test(body)) fail('the dashboard does not list the seller listings');
  rec.notes.push('dashboard actions: ' + ['MARK RESERVED', 'EDIT', 'VIEW'].filter(a => body.includes(a)).join(','));
  await page.goto(BASE + '/dashboard/store', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  if (!/individual seller/.test(await text(page))) rec.issues.push('an individual account is not told why the store page is not theirs');
});

await flow('notifications-and-admin', async (page, rec, bag) => {
  await signIn(page, 'yasmin.ashraf@azbakeya.test');
  await page.goto(BASE + '/notifications', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const before = (await text(page)).match(/(\d+) unread/);
  rec.notes.push('unread: ' + (before ? before[0] : 'none'));
  const mark = page.getByRole('button', { name: /MARK ALL AS READ/i }).first();
  if (!(await mark.count())) rec.issues.push('no MARK ALL AS READ button');
  else if (await mark.isDisabled()) rec.notes.push('nothing unread, so MARK ALL AS READ is disabled');
  else { await mark.click(); await page.waitForTimeout(2000); }
  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  if (!/for admins/i.test(await text(page))) rec.issues.push('a non-admin can see the moderation console');
});

await flow('not-found-and-mobile-layout', async (page, rec, bag) => {
  bag.anon = true;
  bag.expect.push(404);
  const missing = await page.goto(BASE + L.missing, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  if (missing.status() !== 404) rec.issues.push('an unknown route does not answer 404');
  for (const route of [L.home, L.browse, L.login]) {
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, vw: window.visualViewport ? window.visualViewport.width : window.innerWidth }));
    rec.notes.push(`${route} ${m.sw}/${m.iw}`);
    // Compare against the width this run asked for, not window.innerWidth: on a phone layout
    // viewport that grows with the content, innerWidth grows too and the check can never fire.
    const want = page.viewportSize() ? page.viewportSize().width : m.iw;
    if (m.sw > want + 1) rec.issues.push(`horizontal overflow on ${route}: ${m.sw} > ${want} (innerWidth ${m.iw})`);
  }
});

await flow('mobile-menu-opens-and-navigates', async (page, rec, bag) => {
  bag.anon = true;
  // The three-line button only exists below lg; at desktop width the header shows the links.
  if (VP.width >= 1024) { rec.notes.push('skipped at ' + VP.width + ': the menu button is mobile-only'); return; }
  // The three-line button has to actually open the drawer, and the drawer has to be on screen:
  // on a phone the closed panel used to sit past the right edge and widen the page instead.
  // The addresses and the labels come from L and the journey's own language: this walked "/" and
  // pressed an English label, so in the English pass it opened the Arabic home and found no button
  // called "Open menu" - the site was right, the journey was reading the wrong language.
  for (const from of [L.home, L.browse]) {
    await page.goto(BASE + from, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    const menu = page.getByRole('button', { name: /Open menu|افتح القائمة/i }).first();
    if (!(await menu.isVisible().catch(() => false))) { rec.issues.push('no menu button on ' + from); continue; }
    await menu.click({ timeout: 8000 });
    await page.waitForTimeout(500);
    const panel = await page.evaluate(() => {
      // The drawer is the overlay's second child, placed with a logical inset (end-0) so it sits on
      // the right in English and the left in Arabic. Matching "right-0" only worked while the
      // drawer was written for one direction.
      const p = document.querySelector('div.fixed.inset-0.z-60 div.absolute.inset-y-0');
      const r = p ? p.getBoundingClientRect() : null;
      return r ? { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth } : null;
    });
    if (!panel) { rec.issues.push('menu drawer missing on ' + from); continue; }
    if (panel.right > panel.vw + 1) rec.issues.push('menu drawer opens off screen on ' + from + ': right ' + panel.right + ' vs viewport ' + panel.vw);
    const link = page.getByRole('link', { name: /Browse Books|تصفّح الكتب/i }).first();
    if (!(await link.isVisible().catch(() => false))) { rec.issues.push('menu links not visible after opening on ' + from); continue; }
    await link.click({ timeout: 8000 });
    await page.waitForTimeout(1200);
    if (!/\/browse/.test(page.url())) rec.issues.push('menu link did not navigate from ' + from + ', ended at ' + page.url().replace(BASE, ''));
    const stillOpen = await page.evaluate(() => {
      const p = document.querySelector('div.fixed.inset-0.z-60 div.absolute.inset-y-0.right-0');
      const r = p ? p.getBoundingClientRect() : null;
      return r ? Math.round(r.left) < window.innerWidth - 1 : false;
    });
    if (stillOpen) rec.issues.push('menu stayed open after navigating from ' + from);
    rec.notes.push(from + ' -> drawer ' + panel.left + '..' + panel.right + ' of ' + panel.vw + ', navigated, closed');
  }
});


await flow('profile-saves', async (page, rec, bag) => {
  await signIn(page);
  await page.goto(BASE + '/profile', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  const marker = 'verify-' + Date.now();
  const value = 'https://facebook.com/' + marker;
  const field = page.locator('input[name=facebook]').first();
  if (!(await field.count())) fail('the profile page has no Facebook field');
  await field.fill(value);
  await page.getByRole('button', { name: /Save changes/i }).first().click();
  await page.waitForTimeout(2200);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  const after = await page.locator('input[name=facebook]').first().inputValue();
  // The API normalises the address (it adds www.), so the marker is what proves it was kept.
  if (!after.includes(marker)) fail('the profile did not keep the Facebook address after a reload: ' + after);
  rec.notes.push('contact channel saved and survived a reload');
});

await flow('store-page-for-a-bookstore', async (page, rec, bag) => {
  await signIn(page, 'hello@azbakeya.test');
  await page.goto(BASE + '/dashboard/store', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const body = await text(page);
  if (/individual seller/i.test(body)) fail('a bookstore is told the store page is not theirs');
  if (!/branch/i.test(body)) rec.issues.push('the store page does not list the store branches');
  rec.notes.push('store page: ' + body.slice(30, 110));
});

await flow('signed-out-pages-ask-for-a-login', async (page, rec, bag) => {
  bag.anon = true;
  const routes = ['/dashboard', '/dashboard/store', '/profile', '/exchanges', '/messages', '/sell', '/sell/bulk'];
  for (const route of routes) {
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    if (!/\/login/.test(page.url())) rec.issues.push(route + ' did not ask for a login, ended at ' + page.url().replace(BASE, ''));
  }
  rec.notes.push(routes.length + ' signed-in routes checked as a guest');
});

await flow('exchange-accept-and-reject', async (page, rec, bag) => {
  // Two seeded people, both real sessions: one proposes, the other answers from /exchanges.
  await signIn(page, 'nour.hassan@azbakeya.test');
  const owner = await myId(page);
  const target = await otherSellersExchangeListing(page, owner);
  // otherSellersExchangeListing returns a listing that is not nour's, so ask for hers directly.
  const hers = await (await page.request.get(BASE + '/api/listings?pageSize=60')).json();
  const own = (hers.items || []).find(i => i.sellerId === owner && (i.listingType === 'EXCHANGE' || i.listingType === 'BOTH'));
  if (!own) fail('the seed has no exchangeable listing owned by nour');
  await switchTo(page, 'karim.mostafa@azbakeya.test');
  await page.goto(BASE + '/books/' + own.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  const propose = page.getByRole('button', { name: /Propose an Exchange/i }).first();
  if (!(await propose.count())) fail('an exchangeable listing has no Propose an Exchange button');
  await propose.click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /Send Exchange Proposal/i }).first().click();
  await page.waitForTimeout(2500);
  const dialog = flat(await page.locator('[role=dialog]').first().innerText().catch(() => ''));
  if (!/Proposal sent/i.test(dialog)) fail('the proposal was not confirmed');

  await switchTo(page, 'nour.hassan@azbakeya.test');
  await page.goto(BASE + '/exchanges', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const incoming = page.getByRole('button', { name: /^Incoming$/i }).first();
  if (await incoming.count()) { await incoming.click(); await page.waitForTimeout(1200); }
  const reject = page.getByRole('button', { name: /^Reject$/i }).first();
  if (!(await reject.count())) fail('an incoming proposal has no Reject button');
  await reject.click();
  await page.waitForTimeout(2500);
  if (!/Rejected/i.test(await text(page))) rec.issues.push('rejecting an incoming proposal does not say it was rejected');

  // And the other answer: a second proposal, accepted by the owner.
  await switchTo(page, 'karim.mostafa@azbakeya.test');
  await page.goto(BASE + '/books/' + own.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Propose an Exchange/i }).first().click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /Send Exchange Proposal/i }).first().click();
  await page.waitForTimeout(2500);

  await switchTo(page, 'nour.hassan@azbakeya.test');
  await page.goto(BASE + '/exchanges', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const incomingTab = page.getByRole('button', { name: /^Incoming$/i }).first();
  if (await incomingTab.count()) { await incomingTab.click(); await page.waitForTimeout(1200); }
  const accept = page.getByRole('button', { name: /^Accept$/i }).first();
  if (!(await accept.count())) fail('an incoming proposal has no Accept button');
  await accept.click();
  await page.waitForTimeout(2800);
  if (!/Accepted/i.test(await text(page))) rec.issues.push('accepting an incoming proposal does not say it was accepted');
  rec.notes.push('proposed by karim, rejected once and accepted once by the owner');
});


await flow('home-shelf-moves-and-comes-back', async (page, rec, bag) => {
  // The user's report: after swiping a home shelf it jammed and would not come back, and the
  // Previous/More arrows did not follow where the rail actually was. This drags the first shelf
  // with a pointer, checks the rail actually travelled in the direction of the drag, checks the
  // caption and the arrows followed it, and brings it back with the Previous button.
  //
  // It reads scrollLeft, not a transform. The rail is a native scroller in both languages now; the
  // English rail used to be driven by a drag engine that never moved it, and this journey was the
  // only thing saying so.
  bag.anon = true;
  // The arrows are found by their English names, so this walks the English home.
  await page.goto(BASE + L.home, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const track = page.locator('.shelf-track').first();
  if (!(await track.count())) fail('the home page has no shelf to drag');
  // The rail is the desk layout, hidden below sm. On a phone the same books are a two-column grid
  // and there is nothing to drag, so the phone proves the grid and the way to the whole catalogue.
  if (!(await track.isVisible())) {
    const cards = page.locator('main a[href*="/books/"]');
    const count = await cards.count();
    if (count < 2) fail('the phone home shows no shelf books');
    rec.notes.push('phone width: the shelf is a grid of ' + count + ' books, no rail to drag');
    return;
  }
  await track.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);

  const rail = () => page.evaluate(() => {
    const t = document.querySelector('.shelf-track');
    if (!t) return null;
    const first = t.firstElementChild;
    // The caption row sits in the shelf's outer wrapper, one level above the desk that holds the
    // rail, since the caption row and the arrows were put on one line.
    const cap = t.parentElement?.parentElement?.querySelector('[data-shelf-caption]');
    return {
      left: Math.round(t.scrollLeft),
      slide: first ? Math.round(first.getBoundingClientRect().width) : 0,
      caption: cap ? cap.textContent.trim() : '',
      rtl: getComputedStyle(t).direction === 'rtl',
    };
  });
  // A drag settles: the rail animates and then snaps. Read until two reads 250 ms apart agree, so
  // the assertion is on where the rail stopped rather than on where it happened to be passing.
  const settled = async () => {
    let last = await rail();
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(250);
      const now = await rail();
      if (now && last && now.left === last.left) return now;
      last = now;
    }
    return last;
  };

  const start = await rail();
  if (!start) fail('the home page has no shelf to drag');
  const prev = page.getByRole('button', { name: SAY.shelfPrev }).first();
  const next = page.getByRole('button', { name: SAY.shelfNext }).first();
  if (!(await prev.isDisabled())) rec.issues.push('Previous is enabled before the shelf has moved');
  if (await next.isDisabled()) rec.issues.push('the forward arrow is disabled on a shelf with more than a screenful');

  const box = await track.boundingBox();
  if (!box) fail('the shelf has no box to drag');
  const y = box.y + Math.min(box.height / 2, 90);
  const from = box.x + box.width * 0.7;
  await page.mouse.move(from, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(from - i * 26, y);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();

  const moved = await settled();
  // Dragging leftward is forward: positive scrollLeft in English, negative in Arabic.
  const travelled = start.rtl ? start.left - moved.left : moved.left - start.left;
  if (travelled <= 0) fail('dragging the shelf did not move it forward (scrollLeft went from ' + start.left + ' to ' + moved.left + ')');
  if (travelled < Math.max(start.slide * 0.5, 20)) fail('dragging the shelf moved it less than half a slide');
  if (moved.caption === start.caption) fail('the caption under the shelf did not follow the drag');
  // The snap must land on a slide, not between two.
  if (start.slide > 0) {
    const off = Math.abs(moved.left) % start.slide;
    if (off > 4 && Math.abs(off - start.slide) > 4) rec.issues.push('the shelf settled between two slides: ' + off + 'px off');
  }
  if (await prev.isDisabled()) rec.issues.push('Previous stays disabled after the shelf moved: the rail cannot be brought back');

  await prev.click();
  const back = await settled();
  const returned = start.rtl ? start.left - back.left : back.left - start.left;
  if (returned >= travelled) fail('Previous did not bring the shelf back');
  if (Math.abs(back.left - start.left) <= 4 && !(await prev.isDisabled())) rec.issues.push('Previous stays enabled with the shelf back at its start');

  rec.notes.push('dragged from ' + start.left + ' to ' + moved.left + ' (' + moved.caption.slice(0, 18) + '), back to ' + back.left);
});


await flow('dashboard-actions-change-status', async (page, rec, bag) => {
  // The dashboard's own buttons, pressed rather than merely found: mark one listing reserved and
  // put it back, checking the status the page shows after each press.
  await signIn(page);
  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);

  const card = page.locator('li').filter({ has: page.getByRole('button', { name: /^Mark reserved$/i }) }).first();
  if (!(await card.count())) fail('no active listing with a Mark reserved button on the dashboard');
  const before = flat(await card.innerText());

  await card.getByRole('button', { name: /^Mark reserved$/i }).first().click();
  await page.waitForTimeout(2200);
  const afterReserve = await text(page);
  if (!/RESERVED/i.test(afterReserve)) rec.issues.push('pressing Mark reserved does not show the listing as reserved');

  const back = page.getByRole('button', { name: /^Publish$/i }).first();
  if (!(await back.count())) {
    rec.issues.push('a reserved listing has no way back to active');
  } else {
    await back.click();
    await page.waitForTimeout(2200);
    if (!/ACTIVE/i.test(await text(page))) rec.issues.push('pressing Publish does not return the listing to active');
  }
  rec.notes.push('reserved and published back; card started as ' + (before.match(/ACTIVE|RESERVED|SOLD|HIDDEN/) || ['?'])[0]);
});

await flow('exchange-cancel-and-complete', async (page, rec, bag) => {
  // The other two answers a person can give: the sender withdraws, the receiver closes a swap.
  await signIn(page, 'karim.mostafa@azbakeya.test');
  const mine = await myId(page);
  const listings = await (await page.request.get(BASE + '/api/listings?pageSize=60')).json();
  const target = (listings.items || []).find(i => i.sellerId !== mine && (i.listingType === 'EXCHANGE' || i.listingType === 'BOTH'));
  if (!target) fail('no exchangeable listing owned by someone else in the seed');

  await page.goto(BASE + '/books/' + target.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);
  await page.getByRole('button', { name: /Propose an Exchange/i }).first().click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /Send Exchange Proposal/i }).first().click();
  await page.waitForTimeout(2500);

  await page.goto(BASE + '/exchanges', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const outgoing = page.getByRole('button', { name: /^Outgoing$/i }).first();
  if (await outgoing.count()) { await outgoing.click(); await page.waitForTimeout(1200); }
  const cancel = page.getByRole('button', { name: /^Cancel proposal$/i }).first();
  if (!(await cancel.count())) fail('a pending proposal this account sent has no Cancel button');
  await cancel.click();
  await page.waitForTimeout(2500);
  if (!/Cancelled/i.test(await text(page))) rec.issues.push('cancelling a sent proposal does not say it was cancelled');

  // The receiver closes a swap. The state is built here rather than taken from the seed: the
  // desktop run and the phone run share one database in CI, so a journey that consumes the seed's
  // accepted proposal passes once and fails the second time.
  // The shop needs a book to swap, and it must be a new one on every run: the desktop pass and the
  // phone pass share a database in CI, and a listing that has been swapped is no longer available.
  // The listing is created through the API so this journey tests the exchange buttons, not the sell
  // form (sell-publish-and-edit covers that), and it is titled so it is obviously verification data.
  await switchTo(page, 'hello@azbakeya.test');
  const csrf = (await (await page.request.get(BASE + '/api/auth/csrf')).json()).csrfToken;
  const districts = (await (await page.request.get(BASE + '/api/locations/districts')).json()).items;
  const place = districts[0];
  const title = 'Verify swap ' + Date.now();
  const created = await page.request.post(BASE + '/api/listings', {
    headers: { 'X-CSRF-Token': csrf },
    data: {
      title,
      author: 'Verification Author',
      language: 'ar',
      genreId: 1,
      governorateId: place.governorateId,
      districtId: place.id,
      listingType: 'EXCHANGE',
      condition: 'GOOD',
      quantity: 1,
      sourceMethod: 'PHOTO_MANUAL',
    },
  });
  if (created.status() !== 201) fail('could not create the shop listing to swap: ' + created.status());
  const shopBook = { id: (await created.json()).listing.id };
  const shopPublished = await page.request.post(BASE + '/api/listings/' + shopBook.id + '/status', {
    headers: { 'X-CSRF-Token': csrf },
    data: { status: 'ACTIVE' },
  });
  if (shopPublished.status() !== 200) fail('could not publish the shop listing to swap: ' + shopPublished.status());

  await switchTo(page, 'karim.mostafa@azbakeya.test');
  await page.goto(BASE + '/books/' + shopBook.id, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: /Propose an Exchange/i }).first().click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /Send Exchange Proposal/i }).first().click();
  await page.waitForTimeout(2500);

  await switchTo(page, 'hello@azbakeya.test');
  await page.goto(BASE + '/exchanges', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const shopIncoming = page.getByRole('button', { name: /^Incoming$/i }).first();
  if (await shopIncoming.count()) { await shopIncoming.click(); await page.waitForTimeout(1200); }
  const shopAccept = page.getByRole('button', { name: /^Accept$/i }).first();
  if (!(await shopAccept.count())) fail('the bookstore has no incoming proposal to accept');
  await shopAccept.click();
  await page.waitForTimeout(2600);

  const complete = page.getByRole('button', { name: /Mark as completed/i }).first();
  if (!(await complete.count())) {
    rec.issues.push('an accepted proposal offers no Mark as completed button');
  } else {
    await complete.click();
    await page.waitForTimeout(2600);
    if (!/Completed/i.test(await text(page))) rec.issues.push('completing a swap does not say it was completed');
  }
  rec.notes.push('cancelled a sent proposal, then accepted and completed one as the shop');
});


await flow('dashboard-sold-hide-delete', async (page, rec, bag) => {
  // The destructive half of the dashboard, on listings this journey creates and nobody else reads.
  await signIn(page);
  const stamp = Date.now();
  const soldTitle = 'Verify sold ' + stamp;
  const hiddenTitle = 'Verify hidden ' + stamp;
  const deleteTitle = 'Verify delete ' + stamp;
  await createDisposableListing(page, soldTitle);
  await createDisposableListing(page, hiddenTitle);
  await createDisposableListing(page, deleteTitle);

  await page.goto(BASE + '/dashboard', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);

  const cardFor = (title) => page.locator('li').filter({ hasText: title }).first();

  // Mark sold
  const soldCard = cardFor(soldTitle);
  if (!(await soldCard.count())) fail('the disposable listing is not on the dashboard');
  const soldButton = soldCard.getByRole('button', { name: /^Mark sold$/i }).first();
  if (!(await soldButton.count())) fail('an active listing has no Mark sold button');
  await soldButton.click();
  await page.waitForTimeout(2400);
  if (!/SOLD/i.test(await cardFor(soldTitle).innerText().catch(() => ''))) rec.issues.push('pressing Mark sold does not show the listing as sold');

  // A sold listing offers no way back: the API has no transition out of SOLD, so the dashboard must
  // not offer one either (it used to, and pressing it answered 409).
  if (await cardFor(soldTitle).getByRole('button', { name: /^Publish$/i }).count()) {
    rec.issues.push('a sold listing offers Publish, which the API refuses');
  }

  // Hide is not a seller action at all: the only hidden state is moderation's. The dashboard must
  // not offer a button for it (it used to send ACTIVE to an ACTIVE listing and get a 409).
  const hiddenCard = cardFor(hiddenTitle);
  if (await hiddenCard.getByRole('button', { name: /^Hide$/i }).count()) {
    rec.issues.push('an active listing offers Hide, which no seller-assignable status exists for');
  }

  // Delete, cancelled first so the confirmation is proven to do nothing on Keep.
  const deleteCard = cardFor(deleteTitle);
  const deleteButton = deleteCard.getByRole('button', { name: /^Delete$/i }).first();
  if (!(await deleteButton.count())) fail('a listing has no Delete button');
  await deleteButton.click();
  await page.waitForTimeout(900);
  const dialog = page.locator('[role=dialog]').first();
  if (!(await dialog.count())) fail('Delete does not ask for confirmation');
  await page.getByRole('button', { name: /^Keep listing$/i }).first().click();
  await page.waitForTimeout(1600);
  if (!(await cardFor(deleteTitle).count())) rec.issues.push('Keep listing removed the listing anyway');

  await cardFor(deleteTitle).getByRole('button', { name: /^Delete$/i }).first().click();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: /^Delete listing$/i }).first().click();
  await page.waitForTimeout(2600);
  // Deleting takes the listing off the site (EXPIRED under the hood); it stays in the seller's own
  // list with a way back, so the proof is the Removed state and the Publish button, not the row
  // disappearing. The row says Removed rather than Expired: "Expired" is what a clock does, not what
  // pressing Delete did.
  const afterDelete = await cardFor(deleteTitle).innerText().catch(() => '');
  if (!/REMOVED/i.test(afterDelete)) rec.issues.push('deleting a listing does not take it off the site');

  // A sold listing has no moves at all, so Delete there is a button the API refuses.
  if (await cardFor(soldTitle).getByRole('button', { name: /^Delete$/i }).count()) {
    rec.issues.push('a sold listing offers Delete, which the API refuses');
  }
  if (!(await cardFor(deleteTitle).getByRole('button', { name: /^Publish$/i }).count())) {
    rec.issues.push('a listing taken down has no way back from the dashboard');
  }

  rec.notes.push('marked one listing sold, took one down after Keep left it in place, and checked that Hide and sold-Publish are not offered');
});


await flow('admin-console-for-an-admin', async (page, rec, bag) => {
  // The console needs an ADMIN account and the seed has none, so CI promotes one fixture account
  // (admin.verify@azbakeya.test) after seeding. Reports and the hide and restore actions come from
  // the moderation API, so this files a real report first, then proves the database effect of Hide
  // and Restore through the listing's own page.
  await signIn(page, 'nour.hassan@azbakeya.test');
  const csrf = (await (await page.request.get(BASE + '/api/auth/csrf')).json()).csrfToken;
  const me = (await (await page.request.get(BASE + '/api/auth/me')).json()).user;
  const catalogue = (await (await page.request.get(BASE + '/api/listings?limit=20')).json()).items;
  let first = null;
  for (const candidate of catalogue.filter((item) => item.sellerId !== me.id).slice(0, 8)) {
    const filed = await page.request.post(BASE + '/api/moderation/reports', {
      headers: { 'X-CSRF-Token': csrf },
      data: { listingId: candidate.id, reason: 'SPAM', details: 'Verification report for the moderation console.' },
    });
    if (filed.ok()) { first = candidate; break; }
  }
  if (!first) fail('could not file a report for the console journey');
  await page.request.post(BASE + '/api/auth/logout', { headers: { 'X-CSRF-Token': csrf } });

  await signIn(page, 'admin.verify@azbakeya.test');
  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const body = await text(page);
  if (/Moderation is for admins/i.test(body)) fail('an admin account is still shown the gate');
  if (!/Moderation/i.test(body)) fail('the console does not render for an admin');
  if (!body.includes(first.title)) rec.issues.push('the console does not list the report that was just filed');

  const hide = page.getByRole('button', { name: /^Hide listing$/i }).first();
  if (!(await hide.count())) {
    rec.issues.push('the console offers no Hide listing action for an admin');
  } else {
    await hide.click();
    await page.waitForTimeout(1800);
    if ((await text(page)).includes(first.title)) rec.issues.push('Hide leaves the report in the Open queue');
    const hiddenPage = await page.request.get(`${BASE}/books/${first.id}`);
    if (hiddenPage.status() !== 404) rec.issues.push(`the hidden listing still opens (${hiddenPage.status()})`);

    const allFilter = page.getByRole('button', { name: /^All$/i }).first();
    if (await allFilter.count()) { await allFilter.click(); await page.waitForTimeout(900); }
    const restore = page.getByRole('button', { name: /^Restore listing$/i }).first();
    if (!(await restore.count())) {
      rec.issues.push('the console offers no Restore listing action after a hide');
    } else {
      await restore.click();
      await page.waitForTimeout(1800);
      const back = await page.request.get(`${BASE}/books/${first.id}`);
      if (back.status() !== 200) rec.issues.push(`restore does not put the listing back (${back.status()})`);
    }
  }
  rec.notes.push('admin console filed, hid and restored through the moderation API');
});

await flow('arabic-navigation-stays-arabic', async (page, rec, bag) => {
  // A reader who is reading Arabic should still be reading Arabic after every click: opening a
  // book, signing in, opening the account menu, and switching language. Arabic lives at the bare
  // address and English under /en, so every address here is checked for the /en prefix it must not
  // have, not for an /ar prefix it used to have.
  const at = () => page.url().replace(BASE, '');
  const expectUrl = (want, where) => {
    const got = at();
    if (got !== want) rec.issues.push(`${where}: expected ${want}, landed on ${got}`);
  };
  const isArabic = async () => (await page.evaluate(() => document.documentElement.lang || '')).startsWith('ar');

  // 1. The Arabic home.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  expectUrl('/', 'the Arabic home');
  if (!(await isArabic())) rec.issues.push('the Arabic home does not say it is Arabic');

  // 2. A book opened from the Arabic catalogue stays Arabic.
  await page.goto(BASE + '/browse', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  expectUrl('/browse', 'the Arabic catalogue');
  const firstBook = page.locator('a[href^="/books/"]').first();
  if (!(await firstBook.count())) {
    rec.issues.push('the Arabic catalogue offers no book link that stays in Arabic');
  } else {
    const href = await firstBook.getAttribute('href');
    await firstBook.click();
    await page.waitForTimeout(1400);
    if (!/^\/books\/[^/]+$/.test(at())) rec.issues.push('a book opened from Arabic left Arabic: ' + at());
    if (href && at() !== href) rec.issues.push('the book link said ' + href + ' and went to ' + at());
    if (!(await isArabic())) rec.issues.push('the Arabic book page does not say it is Arabic');
  }

  // 3. Signing in from an Arabic page comes back to it.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  // At phone width the sign-in link lives in the drawer, so open it first when the link is hidden.
  async function openDrawerIfNeeded(selector) {
    // Every alternative needs its own :visible. Appending it to a comma-separated list binds it to
    // the last one only, so the first alternative matches a link hidden in the phone drawer and the
    // click waits on an element that will never appear.
    const onlyVisible = selector
      .split(',')
      .map((part) => `${part.trim()}:visible`)
      .join(', ');
    const visible = page.locator(onlyVisible).first();
    if (await visible.count()) return visible;
    const burger = page.locator('button[aria-label="Open menu"]:visible').first();
    if (await burger.count()) {
      await burger.click();
      // The drawer animates open; clicking before it settles finds the link but not the click.
      await page.waitForTimeout(800);
    }
    return page.locator(onlyVisible).first();
  }
  // A drawer link can be visible while its own container still swallows the pointer, so a click
  // that will not land falls back to focusing the link and pressing Enter, which is the same
  // navigation a keyboard reader makes.
  async function pressOrClick(locator) {
    try {
      await locator.click({ timeout: 8000 });
    } catch {
      await locator.focus();
      await page.keyboard.press('Enter');
    }
  }
  // Arabic is the site at its bare address now, so the Arabic header's sign-in is /login and the
  // English one is /en/login. A link that carries the reader into /en is the bug this checks for.
  const signIn = await openDrawerIfNeeded('a[href^="/login"]');
  if (!(await signIn.count())) {
    rec.issues.push('the Arabic header offers no sign-in link');
  } else {
    const signInHref = await signIn.getAttribute('href');
    if (!/^\/login/.test(signInHref || '') || /^\/en\/login/.test(signInHref || '')) {
      rec.issues.push('the Arabic header sends the reader to the English sign-in: ' + signInHref);
    }
    await pressOrClick(signIn);
    await page.waitForTimeout(900);
    const loginUrl = at();
    if (!/^\/login/.test(loginUrl) || /^\/en\/login/.test(loginUrl)) rec.issues.push('the Arabic sign-in link went to ' + loginUrl);
    if (!/next=%2F(?!en)|next=\/(?!en)/.test(loginUrl)) {
      rec.issues.push('the sign-in link from Arabic carries no return path: ' + loginUrl);
    }
    await page.fill('input[name=email]', 'nour.hassan@azbakeya.test');
    await page.fill('input[name=password]', PASS_WORD);
    await Promise.all([
      page.waitForLoadState('networkidle').catch(() => {}),
      page.click('button[type=submit]'),
    ]);
    await page.waitForTimeout(1600);
    // The return path the Arabic sign-in carried is what brings the reader back to /ar.
    expectUrl('/', 'signing in from the Arabic home');
  }

  // 4. The account menu keeps a signed-in Arabic reader in Arabic where the page exists.
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  // The account menu is the desktop menu; at phone width the same links live in the drawer, so the
  // journey follows whichever one this width shows.
  const accountButton = page.locator('button[aria-controls="account-panel"]').first();
  const accountVisible = await accountButton.count() && await accountButton.isVisible();
  if (!accountVisible) {
    const burger = page.locator('button[aria-label="Open menu"]').first();
    if (await burger.count()) { await burger.click(); await page.waitForTimeout(500); }
    const drawerLinks = await page.locator('nav[aria-label="Mobile"] a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
    for (const want of ['/dashboard', '/messages', '/favorites']) {
      if (!drawerLinks.includes(want)) rec.issues.push(`the Arabic drawer does not offer ${want} (saw ${drawerLinks.join(', ')})`);
    }
    if (!drawerLinks.includes('/profile')) rec.issues.push('the Arabic drawer does not offer /profile (saw ' + drawerLinks.join(', ') + ')');
    for (const want of ['/dashboard', '/messages', '/favorites']) {
      await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(900);
      const open = page.locator('button[aria-label="Open menu"]').first();
      if (await open.count()) { await open.click(); await page.waitForTimeout(400); }
      const link = page.locator(`nav[aria-label="Mobile"] a[href="${want}"]`).first();
      if (!(await link.count())) { rec.issues.push('the drawer lost its ' + want + ' link after opening'); continue; }
      await pressOrClick(link);
      await page.waitForTimeout(1600);
      expectUrl(want, `the drawer link to ${want}`);
      if (!(await isArabic())) rec.issues.push(`${want} does not say it is Arabic`);
    }
  } else {
    await accountButton.click();
    await page.waitForTimeout(500);
    const panel = page.locator('#account-panel');
    if (!(await panel.count())) {
      rec.issues.push('the account menu did not open');
    } else {
      const links = await panel.locator('a').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')));
      const arabicPages = ['/dashboard', '/messages', '/favorites'];
      for (const want of arabicPages) {
        if (!links.includes(want)) rec.issues.push(`the Arabic account menu does not offer ${want} (saw ${links.join(', ')})`);
      }
      // The profile page has an Arabic twin now, so the Arabic menu must use it.
      const profile = links.find(h => h === '/profile' || h === '/en/profile');
      if (profile !== '/profile') rec.issues.push('the Arabic account menu does not point at /profile (saw ' + String(profile) + ')');
      for (const want of ['/dashboard', '/messages', '/favorites']) {
        await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(900);
        await page.locator('button[aria-controls="account-panel"]').first().click();
        await page.waitForTimeout(400);
        await page.locator(`#account-panel a[href="${want}"]`).first().click();
        await page.waitForTimeout(1600);
        expectUrl(want, `the account menu link to ${want}`);
        if (!(await isArabic())) rec.issues.push(`${want} does not say it is Arabic`);
      }
    }
  }

  // 5. The language switch lands on the same page in the other language, not on a home page.
  await page.goto(BASE + '/browse', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  // At phone width the switch lives in the drawer, so it needs the same open-first treatment.
  const switcher = await openDrawerIfNeeded('a[hrefLang="en"]');
  if (!(await switcher.count())) {
    rec.issues.push('the Arabic catalogue offers no switch to English');
  } else {
    await pressOrClick(switcher);
    await page.waitForTimeout(1400);
    expectUrl('/en/browse', 'the switch from the Arabic catalogue');
    const back = await openDrawerIfNeeded('a[hrefLang="ar"]');
    if (await back.count()) {
      await pressOrClick(back);
      await page.waitForTimeout(1400);
      expectUrl('/browse', 'the switch back from the English catalogue');
    } else {
      rec.issues.push('the English catalogue offers no switch back to Arabic');
    }
  }

  rec.notes.push('walked the Arabic chrome at ' + (RUN === 'mobile' ? 'phone' : 'desktop') + ' width, checking the address at each step');
});

await browser.close();
const bad = results.filter(r => !r.ok || r.issues.length || r.console.length || r.pageerrors.length || r.failed.length || r.http.length);
console.log(`\n${results.length} journeys, ${results.filter(r => r.ok).length} passed, ${bad.length} with something recorded`);
for (const r of bad) console.log(`  ${r.flow}: ${[...r.issues, ...r.console, ...r.pageerrors, ...r.failed, ...r.http].slice(0, 2).join(' | ')}`);
process.exit(bad.length ? 1 : 0);
