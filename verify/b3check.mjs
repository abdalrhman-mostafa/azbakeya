import { chromium } from '/tmp/azb/azbakeya-frontend/node_modules/playwright-core/index.mjs';
const B='https://azbakeya.com';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox','--disable-dev-shm-usage']});
for (const [name,vp] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844}]]) {
  for (const [lang,path] of [['en','/en'],['ar','/']]) {
    const ctx=await b.newContext({viewport:vp,isMobile:name==='mobile',hasTouch:name==='mobile'});
    const p=await ctx.newPage();
    await p.goto(B+path,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(1500);
    const caption = p.locator('[data-shelf-caption]');
    const count = await caption.count();
    const box = count ? await caption.first().boundingBox() : null;
    const menu = await p.locator('button[aria-label]').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')).filter(Boolean));
    const overflow = await p.evaluate(()=>document.documentElement.scrollWidth - document.documentElement.clientWidth);
    console.log(`${name}/${lang}: caption=${count?`${Math.round(box.width)}x${Math.round(box.height)}`:'none'} overflow=${overflow}px menuButtons=${JSON.stringify(menu.slice(0,3))}`);
    await ctx.close();
  }
}
await b.close();
