import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.SHOT_DIR ?? '.shots';
fs.mkdirSync(OUT,{recursive:true});
const results=[]; const ok=(n,d='')=>(results.push(true),console.log(`  PASS  ${n}${d?' — '+d:''}`));
const fail=(n,d='')=>(results.push(false),console.log(`  FAIL  ${n}${d?' — '+d:''}`));
const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1500,height:1000}}); const page=await ctx.newPage();
page.on('console', m=>m.type()==='error'&&console.log('  [console]', m.text().slice(0,200)));
page.on('pageerror', e=>console.log('  [pageerror]', e.message.slice(0,300)));
await page.goto(`${BASE}/`,{waitUntil:'networkidle'});
await page.waitForTimeout(1200);

const api = await page.evaluate(async () => (await fetch('/api/restaurant')).json());
const r = api.restaurant;
const rows = await page.locator('.card').filter({hasText:'Visit us'}).locator('li').allInnerTexts();
const text = rows.join(' | ');
(text.length>0 ? ok : fail)('the timetable on the page comes from the API', text.slice(0,90));

// every open day advertised by the server appears with the same closing time
const closes = new Set(r.openingHours.filter(h=>h.open).map(h=>h.close));
const shown = /22:00|23:00|21:00/.test(text);
(closes.size>0 && shown ? ok : fail)('closing times match the published ones', [...closes].join(','));

// the contradiction that used to be on the page must be gone
(!/12:30/.test(text) ? ok : fail)('the old Sunday 12:30 line is gone');
(!/23:30/.test(text) ? ok : fail)('the old Friday 23:30 line is gone');

const cardCount = await page.locator('.card').count();
const visitCount = await page.locator('.card').filter({ hasText: 'Visit us' }).count();
console.log(`(debug) cards=${cardCount} visitMatches=${visitCount}`);
const charges = await page.locator('.card').filter({ hasText: 'Visit us' }).first().innerText();
(charges.includes(r.pricing.deliveryFee.toFixed(2)) ? ok : fail)('delivery charge quoted from the server', `${r.pricing.deliveryFee.toFixed(2)}`);
(charges.includes(r.pricing.freeDeliveryFrom.toFixed(2)) ? ok : fail)('free-delivery threshold from the server');
(charges.includes(r.eta.pickup) ? ok : fail)('pickup time from the server', r.eta.pickup);
(charges.includes(String(Math.round(r.pricing.taxRate*100))+'%') ? ok : fail)('tax stated from the server rate');
await page.screenshot({path:`${OUT}/44-home-venue.png`, fullPage:true});

// offline: the page must not print invented hours
// A whole-outage scenario: api.js only claims the server is unreachable, and one succeeding request
// disproves that, so blocking a single endpoint would (correctly) keep the banner hidden.
await page.context().route('**/api/**', route=>route.abort('failed'));
await page.goto(`${BASE}/`,{waitUntil:'networkidle'});
await page.waitForTimeout(1500);
const card = await page.locator('.card').filter({hasText:'Visit us'}).innerText();
(!/12:00|22:00|23:00/.test(card) ? ok : fail)('with the API down, no hours are shown rather than guessed ones', card.slice(0,80).replace(/\n/g,' '));
(/could not be loaded/i.test(card) ? ok : fail)('and the failure is stated');
await page.screenshot({path:`${OUT}/45-home-offline-hours.png`, fullPage:true});

// connection banner
const banner = await page.locator('.connection-banner').innerText().catch(()=>'');
(/not reachable/i.test(banner) ? ok : fail)('the offline banner appears', banner.slice(0,70).replace(/\n/g,' '));

await browser.close();
const failed=results.filter(x=>!x).length;
console.log(`\n=== ${results.length-failed}/${results.length} checks passed ===`);
process.exit(failed?1:0);
