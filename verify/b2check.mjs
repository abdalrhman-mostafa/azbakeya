import { chromium } from '/tmp/azb/azbakeya-frontend/node_modules/playwright-core/index.mjs';
const B='https://azbakeya.com';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
const p=await (await b.newContext({viewport:{width:1440,height:900}})).newPage();
for (const u of ['/en/browse','/en/browse?sort=price-asc','/en/browse?sort=price-desc','/en/browse?genre=fiction']) {
  await p.goto(B+u,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1200);
  const prices = await p.locator('a[href^="/en/books/"]').evaluateAll(as=>as.slice(0,3).map(a=>(a.innerText.match(/([0-9][0-9,]*)\s*EGP/)||['-'])[0]));
  const text=(await p.locator('main, #main').first().innerText()).replace(/\s+/g,' ');
  const sortWord=(text.match(/(Recently listed|Price: Low to High|Price: High to Low|Oldest first)/)||['(no sort word)'])[0];
  const results=(text.match(/[0-9]+ results/)||['?'])[0];
  console.log(u.padEnd(30), '|', results, '| sort shows:', sortWord, '| prices:', prices.join(' , '));
}
// the chip must stay English
await p.goto(B+'/en/browse?genre=fiction',{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1000);
const chip=p.locator('ul a[href*="browse"]').first();
console.log('chip href:', await chip.getAttribute('href'));
await b.close();
