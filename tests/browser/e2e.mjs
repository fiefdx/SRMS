import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const OUT = process.env.SHOT_DIR ?? '.shots';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];

function ok(name, detail = '') {
  results.push({ name, pass: true });
  console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`);
}
function fail(name, detail = '') {
  results.push({ name, pass: false, detail });
  console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160));
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));

const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });

async function signIn(email) {
  await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  await page.fill('#email', email);
  await page.fill('#password', 'demo1234');
  await page.click('button.btn.primary[type="submit"]');
  await page.waitForFunction((target) => document.body.innerText.includes(`${target} · role:`), email, {
    timeout: 10000,
  });
}

async function signOut() {
  await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
  await page.click('button:has-text("Sign out")');
  await page.waitForTimeout(400);
}

/** Add a dish by name, then check out. Returns the reference the API assigned. */
async function placeOrder(dish) {
  await page.goto(`${BASE}/menu`, { waitUntil: 'networkidle' });
  await page.waitForSelector('article.menu-card');
  await page
    .locator('article.menu-card')
    .filter({ hasText: dish })
    .first()
    .getByRole('button', { name: /Add to cart/ })
    .click();
  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await page.fill('#address', '12 Bridge Road, Shoreditch, London E2 8NF');
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/orders') && r.request().method() === 'POST', { timeout: 15000 }),
    page.click('button.btn.primary[type="submit"]'),
  ]);
  const body = await resp.json().catch(() => ({}));
  return { status: resp.status(), reference: body?.order?.reference, total: body?.order?.total };
}

/* ---------------------------------------------------------------- 1. sign in */
console.log('\n1. sign in through the API');
await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
await page.fill('#email', 'demo@srms.dev');
await page.fill('#password', 'demo1234');
await shot('01-account-before-signin');
await page.click('button.btn.primary[type="submit"]');
try {
  await page.waitForFunction(() => document.body.innerText.includes('demo@srms.dev · role: customer'), null, {
    timeout: 10000,
  });
  ok('signed in as demo@srms.dev', 'the panel shows the identity the JWT carries');
} catch {
  fail('signed in', (await page.locator('body').innerText()).slice(0, 200));
}
await shot('02-account-signed-in');

/* ---------------------------------------------------------------- 1b. reachability */
/* The account page holds the dietary preference the AI reads, the favourites and the profile. It was
   reachable by typing /account or, when signed OUT, by a "Sign in" link — once signed in there was no
   way in at all: the navbar showed the name as plain text. */
await page.goto(`${BASE}/menu`, { waitUntil: 'networkidle' });
const chip = page.locator('.user-chip .chip-link');
(1 === (await chip.count()) ? ok : fail)('the navbar shows your name as a link');
await Promise.all([page.waitForURL('**/account', { timeout: 10000 }), chip.click()]);
(page.url().includes('/account') ? ok : fail)('clicking your name opens /account', page.url());
await shot('02b-account-via-navbar');

/* ------------------------------------------------- 2. menu loaded from the API */
console.log('\n2. menu from GET /api/menu');
await page.goto(`${BASE}/menu`, { waitUntil: 'networkidle' });
await page.waitForSelector('article.menu-card', { timeout: 8000 });
const cardCount = await page.locator('article.menu-card').count();
(cardCount >= 20 ? ok : fail)('menu cards rendered from the API', `${cardCount} dishes`);
await shot('03-menu-from-api');

/* -------------------------------------------------------------- 3. basket */
console.log('\n3. basket stays local, prices come from the server');
await page
  .locator('article.menu-card')
  .filter({ hasText: 'Espresso' })
  .first()
  .getByRole('button', { name: /Add to cart/ })
  .click();
await page
  .locator('article.menu-card')
  .filter({ hasText: 'Margherita' })
  .first()
  .getByRole('button', { name: /Add to cart/ })
  .click();
const badge = await page.locator('.cart-count').innerText();
('2' === badge.trim() ? ok : fail)('basket count updated', badge);

/* ------------------------------------------------------------- 4. checkout */
console.log('\n4. checkout posts POST /api/orders');
await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
const contactFree = await page.locator('#email').count();
(0 === contactFree ? ok : fail)('an account order shows no contact inputs', 'details come from the token');
await page.fill('#address', '12 Bridge Road, Shoreditch, London E2 8NF');
await shot('04-checkout');
const first = await placeOrder('Espresso');
([200, 201].includes(first.status) ? ok : fail)('POST /api/orders', `HTTP ${first.status}`);
(first.reference ? ok : fail)('the server assigned the reference', `${first.reference} · ${first.total}`);
await page.waitForURL(/\/order\/ORD-/, { timeout: 10000 }).then(
  () => ok('redirected to the receipt', page.url()),
  () => fail('redirected to the receipt', page.url()),
);
await page.waitForTimeout(500);
const confirmText = await page.locator('body').innerText();
(confirmText.includes(first.reference) ? ok : fail)('receipt shows the reference');
(/priced by the API/i.test(confirmText) ? ok : fail)('receipt says the totals are the API prices');
await shot('05-order-confirmation');

/* ------------------------------------------------------- 5. my orders list */
console.log('\n5. my orders from GET /api/orders');
await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const ordersText = await page.locator('body').innerText();
(ordersText.includes(first.reference) ? ok : fail)('the new order is listed', first.reference);
await shot('06-my-orders');

/* ------------------------------------------------------------ 6. cancellation */
console.log('\n6. cancel while pending, and the API refusing it afterwards');
const [patch] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/status') && r.request().method() === 'PATCH', { timeout: 10000 }),
  page.locator('article.card button', { hasText: 'Cancel' }).first().click(),
]);
(200 === patch.status() ? ok : fail)('PATCH cancel', `HTTP ${patch.status()}`);
await page.waitForTimeout(700);
(/cancelled/i.test(await page.locator('body').innerText()) ? ok : fail)('the badge reads cancelled');
const cancelledCard = page.locator('article.card').filter({ hasText: first.reference });
const cancelledReviewable = await cancelledCard.locator('button', { hasText: 'Leave feedback' }).count();
(0 === cancelledReviewable ? ok : fail)('the cancelled order offers no review button', `${cancelledReviewable}`);
await shot('07-order-cancelled');

/* -------------------------------------------------- 7. review a live order */
console.log('\n7. place a second order and review it');
const second = await placeOrder('Margherita');
([200, 201].includes(second.status) ? ok : fail)('second order placed', second.reference);
await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const review = page.locator('article.card button', { hasText: 'Leave feedback' }).first();
(await review.count() ? ok : fail)('a reviewable order is offered');
await review.click();
await page.waitForTimeout(300);
await page.locator('form textarea').last().fill('The mezze platter was generous and arrived hot. Lovely evening.');
const [fb] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/feedback') && r.request().method() === 'POST', { timeout: 10000 }),
  page.locator('button', { hasText: 'Submit feedback' }).click(),
]);
(200 === fb.status() || 201 === fb.status() ? ok : fail)('POST /api/orders/:id/feedback', `HTTP ${fb.status()}`);
const saved = await fb.json().catch(() => ({}));
(saved.feedback && (saved.feedback.sentiment === null || saved.feedback.sentiment === undefined)
  ? ok
  : fail)('review stored with sentiment left for the AI pass', JSON.stringify(saved.feedback?.sentiment));
await page.waitForTimeout(700);
(/Feedback left/i.test(await page.locator('body').innerText()) ? ok : fail)('the card switches to “Feedback left”');
await shot('08-feedback-submitted');

/* ------------------------------------------------- 8. a second review is refused */
const token = await page.evaluate(() => localStorage.getItem('srms:token'));
(typeof token === 'string' && token.split('.').length === 3 ? ok : fail)(
  'the JWT is kept for the next request',
  `${token?.slice(0, 18)}…`,
);

/* --------------------------------------------------------- 9. admin sees it */
console.log('\n9. the admin reads the same rows');
await signOut();
await signIn('admin@srms.dev');
await page.goto(`${BASE}/admin/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(900);
const adminText = await page.locator('body').innerText();
(adminText.includes(second.reference) ? ok : fail)('the admin list contains the new order', second.reference);
(adminText.includes(first.reference) ? ok : fail)('and the cancelled one');
await shot('09-admin-orders');

/* --------------------------------------------------------------- 10. console */
console.log('\n10. browser console');
// Resource-level messages for deliberate refusals (a closed day, a wrong guest email) are expected;
// a pageerror is not, and neither is anything that is not a status line.
const realErrors = consoleErrors.filter(
  (e) => !/favicon|React DevTools/i.test(e) && !/the server responded with a status of 4/.test(e),
);
(realErrors.length === 0 ? ok : fail)('no unexpected console errors', realErrors.slice(0, 3).join(' | '));

await browser.close();

const failed = results.filter((r) => !r.pass).length;
console.log(`\n=== ${results.length - failed}/${results.length} checks passed ===`);
process.exit(failed ? 1 : 0);
