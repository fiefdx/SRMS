import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.SHOT_DIR ?? '.shots';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const ok = (n, d = '') => (results.push(true), console.log(`  PASS  ${n}${d ? ' — ' + d : ''}`));
const fail = (n, d = '') => (results.push(false), console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

/* -------------------------------------------------------------------- sign in */
await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
await page.fill('#email', 'demo@srms.dev');
await page.fill('#password', 'demo1234');
await page.click('button.btn.primary[type="submit"]');
await page.waitForTimeout(1500);

/* ------------------------------------------------------------------ open chat */
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.click('.chat-launcher');
await page.waitForSelector('.chat-panel', { state: 'visible' });
await shot('40-chat-open');

async function ask(question) {
  const awaited = page.waitForResponse(
    (r) => r.url().includes('/api/ai/ask') && r.request().method() === 'POST',
    { timeout: 20000 },
  );
  await page.fill('.chat-input input.input', question);
  await page.click('.chat-input button[type="submit"]');
  const res = await awaited;
  await page.waitForTimeout(700);
  const text = await page.locator('.chat-log .bubble.assistant').last().innerText();
  return { status: res.status(), text };
}

/* -------------------------------------------------- the six questions, live data */
console.log('\n1. the required questions, answered from the database');

const specials = await page.evaluate(async () => {
  const menu = await fetch('/api/menu?todaySpecial=true').then((r) => r.json());
  return menu.items?.[0]?.name ?? null;
});
const q1 = await ask("What are today's specials?");
(200 === q1.status ? ok : fail)('POST /api/ai/ask', `HTTP ${q1.status}`);
(specials && q1.text.includes(specials) ? ok : fail)('the special comes from menu_items', `${specials} → ${q1.text.slice(0, 60)}…`);

const vegetarian = await page.evaluate(async () => {
  const menu = await fetch('/api/menu?dietary=vegetarian&limit=100').then((r) => r.json());
  return menu.items.map((i) => i.name);
});
const q2 = await ask('What vegetarian meals do you have?');
(vegetarian.some((name) => q2.text.includes(name)) ? ok : fail)(
  'the vegetarian answer names real vegetarian dishes',
  q2.text.slice(0, 70),
);

const q3 = await ask('What do you recommend?');
(/recommend|ordered/i.test(q3.text) ? ok : fail)('recommendation is data-backed', q3.text.slice(0, 70));
(/source:/.test(q3.text) ? ok : fail)('the bubble shows which tables it read', q3.text.match(/source: [^\n·]*/)?.[0]);

const q4 = await ask('Where is my order ORD-1001?');
(/ORD-1001|preparing|ready|delivered|cancelled|pending/i.test(q4.text) ? ok : fail)(
  'a personal question is answered from this account',
  q4.text.slice(0, 70),
);

const q5 = await ask('What are your opening hours?');
(/closed on Monday|12:00|22:00|Tuesday/i.test(q5.text) ? ok : fail)('hours come from the server config', q5.text.slice(0, 70));

const q6 = await ask('Do you sell bicycle parts?');
(/cannot|could not|not sure|sorry|help with/i.test(q6.text) ? ok : fail)('an off-topic question is admitted, not invented', q6.text.slice(0, 80));
await shot('41-chat-answers');

/* --------------------------------------------------------- preference aware ask */
console.log('\n2. the saved dietary preference travels with the question');
await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
const veganToggle = page.locator('label.checkbox').filter({ hasText: /^Vegan$/i });
if ((await veganToggle.count()) > 0) {
  await veganToggle.first().click();
  await page.waitForTimeout(500);
  ok('vegan preference saved in this browser');
} else {
  fail('vegan preference toggle', 'not found');
}

await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.click('.chat-launcher');
await page.waitForSelector('.chat-panel', { state: 'visible' });

let sentBody = null;
page.on('request', (req) => {
  if (req.url().includes('/api/ai/ask') && req.method() === 'POST') sentBody = req.postData();
});
const q7 = await ask('What do you recommend?');
const parsed = sentBody ? JSON.parse(sentBody) : {};
(Array.isArray(parsed?.preferences?.dietary) && parsed.preferences.dietary.includes('vegan') ? ok : fail)(
  'the request carries the saved preference',
  sentBody?.slice(0, 120),
);
(/preference/i.test(q7.text) ? ok : fail)('the answer says it used the preference', q7.text.slice(0, 90));
const veganOk = await page.evaluate(async () => {
  const menu = await fetch('/api/menu?dietary=vegan&limit=100').then((r) => r.json());
  return menu.items.map((i) => i.name);
});
(veganOk.some((name) => q7.text.includes(name)) ? ok : fail)('and recommends a dish that is actually vegan');
await shot('42-chat-preference');

/* ---------------------------------------------------------------- offline path */
console.log('\n3. when the API is unreachable the fallback admits it');
await context.route('**/api/ai/ask', (route) => route.abort('failed'));
const bubblesBefore = await page.locator('.chat-log .bubble.assistant').count();
await page.fill('.chat-input input.input', 'Do you have gluten-free options?');
await page.click('.chat-input button[type="submit"]');
await page.waitForTimeout(2500);
const bubblesAfter = await page.locator('.chat-log .bubble.assistant').count();
(bubblesAfter > bubblesBefore ? ok : fail)('the conversation still continues with no server', `${bubblesBefore} → ${bubblesAfter}`);
const lastBubble = await page.locator('.chat-log .bubble.assistant').last().innerText();
(/local fallback|could not be reached|Answered by the rules/i.test(lastBubble) ? ok : fail)(
  'the fallback is labelled instead of pretending to be live',
  lastBubble.slice(-90),
);
await shot('43-chat-offline-fallback');
await context.unroute('**/api/ai/ask');

console.log('\n4. console');
const real = consoleErrors.filter(
  (e) => !/favicon|React DevTools/i.test(e) && !/the server responded with a status of 4/.test(e) && !/Failed to load resource: net::ERR_FAILED/.test(e),
);
(real.length === 0 ? ok : fail)('no unexpected console errors', real.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n=== ${results.length - failed}/${results.length} checks passed ===`);
process.exit(failed ? 1 : 0);
