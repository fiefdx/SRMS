import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const API = process.env.API_URL ?? 'http://localhost:4000/api';
const OUT = process.env.SHOT_DIR ?? '.shots';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const consoleErrors = [];
const ok = (n, d = '') => (results.push(true), console.log(`  PASS  ${n}${d ? ' — ' + d : ''}`));
const fail = (n, d = '') => (results.push(false), console.log(`  FAIL  ${n}${d ? ' — ' + d : ''}`));

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const email = `guest.${Date.now()}@example.com`;

/* ------------------------------------------------- 1. order without an account */
console.log('\n1. a guest orders, no account involved');
await page.goto(`${BASE}/menu`, { waitUntil: 'networkidle' });
await page.waitForSelector('article.menu-card');
await page
  .locator('article.menu-card')
  .filter({ hasText: 'Chicken Alfredo' })
  .first()
  .getByRole('button', { name: /Add to cart/ })
  .click();
await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
const hasContactForm = await page.locator('#name').count();
(hasContactForm ? ok : fail)('a guest is asked for contact details');
await page.fill('#name', 'Priya Raman');
await page.fill('#email', email);
await page.fill('#phone', '+44 7700 900456');
await page.fill('#address', '7 Quay Street, Rotherhithe, London SE16 4QT');
await shot('10-guest-checkout');
const [resp] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/orders') && r.request().method() === 'POST', { timeout: 15000 }),
  page.click('button.btn.primary[type="submit"]'),
]);
const body = await resp.json().catch(() => ({}));
const ref = body?.order?.reference;
([200, 201].includes(resp.status()) && ref ? ok : fail)('POST /api/orders as a guest', `HTTP ${resp.status()} · ${ref}`);
(body?.order?.userId === null ? ok : fail)('the order is stored without an account', `userId: ${body?.order?.userId}`);
await page.waitForURL(/\/order\/ORD-/, { timeout: 10000 });
await page.waitForTimeout(500);
(/7 Quay Street/.test(await page.locator('body').innerText()) ? ok : fail)(
  'the receipt shows the address the API stored',
);
await shot('11-guest-receipt');

/* ------------------------------------------------------ 2. proving ownership */
console.log('\n2. finding the order again is gated on reference + email');
await page.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
(await page.locator('#guest-reference').count() ? ok : fail)('the guest is offered a lookup, not a list');
await page.fill('#guest-reference', ref);
await page.fill('#guest-email', 'someone.else@example.com');
const [wrong] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/orders/reference/'), { timeout: 10000 }),
  page.locator('button:has-text("Find order")').click(),
]);
([401, 403, 404].includes(wrong.status()) ? ok : fail)(
  'the wrong email does not reveal the order',
  `HTTP ${wrong.status()}`,
);
await page.waitForTimeout(400);
(await page.locator('.error').innerText().catch(() => '')).length > 0
  ? ok('the refusal is explained on screen')
  : fail('the refusal is explained on screen');
await shot('12-guest-lookup-refused');

await page.fill('#guest-email', email);
const [right] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/orders/reference/'), { timeout: 10000 }),
  page.locator('button:has-text("Find order")').click(),
]);
(200 === right.status() ? ok : fail)('the right pair finds it', `HTTP ${right.status()}`);
await page.waitForTimeout(800);
const listText = await page.locator('body').innerText();
(listText.includes(ref) ? ok : fail)('the found order is listed', ref);
((listText.match(/ORD-\d+/g) ?? []).length <= 2 ? ok : fail)(
  'and nothing else is listed',
  `${new Set(listText.match(/ORD-\d+/g)).size} references on screen`,
);
await shot('13-guest-order-found');

/* ------------------------------------------------------------ 3. guest cancel */
console.log('\n3. the guest can cancel through the reference route');
const cards = page.locator('article.card').filter({ hasText: ref });

/* A guest order CAN be reviewed — POST /orders/reference/:ref/feedback takes the email as proof of
   ownership. An earlier build hid the button unless there was a user, so this suite asserted the missing
   feature as if it were the rule. It now asserts the round trip instead. */
const reviewButton = cards.locator('button', { hasText: 'Leave feedback' });
(1 === (await reviewButton.count()) ? ok : fail)('a guest order offers the review form');
await reviewButton.first().click();
await cards.locator('textarea').fill('The lamb was tender and the delivery arrived early.');
const [fb] = await Promise.all([
  page.waitForResponse(
    (r) => r.url().includes('/api/orders/reference/') && r.url().includes('/feedback') && r.request().method() === 'POST',
    { timeout: 15000 },
  ),
  cards.locator('button:has-text("Submit feedback")').click(),
]);
([200, 201].includes(fb.status()) ? ok : fail)('POST /orders/reference/:ref/feedback', `HTTP ${fb.status()}`);
await page.waitForTimeout(1000);
const afterReview = await page.locator('body').innerText();
(afterReview.includes('The lamb was tender') ? ok : fail)('the review is shown on the card');
(1 !== (await cards.locator('button:has-text("Leave feedback")').count()) ? ok : fail)(
  'the card stops offering a second review',
);
const dup = await page.request.post(`${API}/orders/reference/${ref}/feedback`, {
  data: { email, rating: 4, comment: 'trying twice' },
});
(409 === dup.status() ? ok : fail)('the API refuses a second review of it', `HTTP ${dup.status()}`);
await shot('13b-guest-reviewed');
const [patch] = await Promise.all([
  page.waitForResponse(
    (r) => r.url().includes('/api/orders/reference/') && r.request().method() === 'PATCH',
    { timeout: 10000 },
  ),
  cards.locator('button', { hasText: 'Cancel' }).first().click(),
]);
(200 === patch.status() ? ok : fail)('PATCH /orders/reference/:ref/status', `HTTP ${patch.status()}`);
await page.waitForTimeout(700);
(/cancelled/i.test(await page.locator('body').innerText()) ? ok : fail)('the card reads cancelled');
await shot('14-guest-cancelled');

/* ------------------------------------------------ 4. nobody else's history */
console.log('\n4. a fresh browser cannot see it');
const other = await (await browser.newContext()).newPage();
await other.goto(`${BASE}/orders`, { waitUntil: 'networkidle' });
await other.waitForTimeout(700);
const otherText = await other.locator('body').innerText();
(!otherText.includes(ref) ? ok : fail)('another browser sees no orders at all');
await other.close();

console.log('\n5. console');
// Resource-level messages for deliberate refusals (a closed day, a wrong guest email) are expected;
// a pageerror is not, and neither is anything that is not a status line.
const real = consoleErrors.filter(
  (e) => !/favicon|React DevTools/i.test(e) && !/the server responded with a status of 4/.test(e),
);
(real.length === 0 ? ok : fail)('no unexpected console errors', real.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(`\n=== ${results.length - failed}/${results.length} checks passed ===`);
process.exit(failed ? 1 : 0);
