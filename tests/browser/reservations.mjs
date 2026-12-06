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
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 160)));
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function nextWeekday(name) {
  const target = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(name);
  const d = new Date();
  d.setDate(d.getDate() + ((target - d.getDay() + 7) % 7 || 7));
  return iso(d);
}

/* ------------------------------------------------------------------- 1. meta */
console.log('\n1. the form asks the API what the rules are');
await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
await page.fill('#email', 'demo@srms.dev');
await page.fill('#password', 'demo1234');
await page.click('button.btn.primary[type="submit"]');
await page.waitForTimeout(1200);

await page.goto(`${BASE}/reserve`, { waitUntil: 'networkidle' });
const metaCall = page.waitForResponse((r) => r.url().includes('/api/restaurant'), { timeout: 8000 })
  .then((r) => r.json())
  .catch(() => null);
const availCall = page.waitForResponse((r) => r.url().includes('/api/reservations/availability'), {
  timeout: 15000,
});
await page.reload({ waitUntil: 'networkidle' });
const meta = await metaCall;
(meta?.restaurant?.openingHours?.length === 7 ? ok : fail)('GET /api/restaurant served the opening hours');
(meta?.restaurant?.maxPartySize >= 1 ? ok : fail)('max party comes from the server', `${meta?.restaurant?.maxPartySize}`);
await availCall;
ok('availability probed the API');
await page.waitForTimeout(600);
const aside = await page.locator('aside').first().innerText();
(/table\(s\) free/i.test(aside) ? ok : fail)('the aside lists free tables from the API', aside.split('\n')[1]?.slice(0, 60));
await shot('20-reserve-availability');

/* --------------------------------------------------- 2. closed days are server-decided */
console.log('\n2. a closed day is refused by the server rules, not a hardcoded list');
const monday = nextWeekday('Monday');
await page.fill('#date', monday);
await page.waitForTimeout(900);
const closedAside = await page.locator('aside').first().innerText();
(/closed/i.test(closedAside) ? ok : fail)('the aside says the restaurant is closed', closedAside.split('\n')[1]?.slice(0, 70));
const submitDisabled = await page.locator('button[type="submit"]').isDisabled();
(submitDisabled ? ok : fail)('the submit button is disabled for a closed day');
await shot('21-reserve-closed-day');

/* -------------------------------------------------------------- 3. book a table */
console.log('\n3. booking posts POST /api/reservations');
const tuesday = nextWeekday('Tuesday');
await page.fill('#date', tuesday);
await page.waitForTimeout(900);
await page.selectOption('#time', '19:00').catch(() => {});
await page.waitForTimeout(700);
const [book] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/reservations') && r.request().method() === 'POST', { timeout: 15000 }),
  page.click('button[type="submit"]'),
]);
(201 === book.status() || 200 === book.status() ? ok : fail)('POST /api/reservations', `HTTP ${book.status()}`);
const booked = (await book.json().catch(() => ({})))?.reservation ?? {};
(booked.reference ? ok : fail)('the API assigned the reference', booked.reference);
(booked.table?.label ? ok : fail)('the API assigned the table, not the browser', booked.table?.label);
await page.waitForURL(/\/reservations$/, { timeout: 10000 }).then(
  () => ok('landed on the bookings list'),
  () => fail('landed on the bookings list', page.url()),
);
await page.waitForTimeout(900);
const listText = await page.locator('body').innerText();
(listText.includes(booked.reference) ? ok : fail)('the new booking is listed', booked.reference);
(listText.includes(booked.table?.label ?? 'zzz') ? ok : fail)('the assigned table is shown');
await shot('22-my-reservations');

/* ----------------------------------------------------- 4. cancelling goes through */
console.log('\n4. cancelling is a status change the API may refuse');
const card = page.locator('article.card').filter({ hasText: booked.reference });
const [cancel] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/status') && r.request().method() === 'PATCH', { timeout: 10000 }),
  card.locator('button', { hasText: 'Cancel booking' }).click(),
]);
(200 === cancel.status() ? ok : fail)('PATCH /reservations/:id/status', `HTTP ${cancel.status()}`);
await page.waitForTimeout(700);
(/Cancelled/i.test((await card.innerText()).slice(0, 400)) ? ok : fail)('the card reads cancelled');
await shot('23-reservation-cancelled');

/* --------------------------------------------- 5. the double-booking lock, from the browser */
console.log('\n5. two simultaneous bookings for one table');
const race = await page.evaluate(async () => {
  const token = localStorage.getItem('srms:token');
  // A Friday evening: the kitchen serves 12:00-23:00, so 20:30-22:00 is inside service. The table is
  // chosen from what the availability endpoint says is free, so the test is racing for a table that is
  // genuinely empty rather than one a previous run already took.
  const date = new Date();
  date.setDate(date.getDate() + ((5 - date.getDay() + 7) % 7 || 7));
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const freeNow = await fetch(
    `/api/reservations/availability?date=${day}&startTime=20:30&endTime=22:00&partySize=2`,
  ).then((r) => r.json());
  const targetTable = (freeNow.tables ?? [])[0]?.id;
  if (!targetTable) return { a: { status: 0, message: 'no free table to race for' }, b: {} };
  const body = JSON.stringify({
    date: day,
    startTime: '20:30',
    endTime: '22:00',
    partySize: 2,
    tableId: targetTable,
  });
  const send = () =>
    fetch('/api/reservations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body,
    }).then(async (r) => {
      const parsed = await r.json().catch(() => ({}));
      return { status: r.status, code: parsed?.error?.code, message: parsed?.error?.message };
    });
  const [a, b] = await Promise.all([send(), send()]);
  return { a, b };
});
const accepted = [race.a, race.b].filter((r) => r.status === 201).length;
const refused = [race.a, race.b].filter((r) => r.status === 409);
(1 === accepted ? ok : fail)('exactly one booking was accepted', JSON.stringify([race.a, race.b]));
(refused.length === 1 ? ok : fail)('the other was refused', refused[0]?.code);
('TABLE_ALREADY_BOOKED' === refused[0]?.code ? ok : fail)('with the double-booking code', refused[0]?.code);

/* ------------------------------------------------------------ 6. booking a guest table */
console.log('\n6. a guest can book without an account');
await page.goto(`${BASE}/account`, { waitUntil: 'networkidle' });
await page.click('button:has-text("Sign out")');
await page.waitForTimeout(500);
await page.goto(`${BASE}/reserve`, { waitUntil: 'networkidle' });
await page.waitForTimeout(700);
(await page.locator('#name').count() ? ok : fail)('a guest is asked for contact details');
await page.fill('#name', 'Priya Raman');
await page.fill('#email', `guest.${Date.now()}@example.com`);
await page.fill('#phone', '+44 7700 900456');
await page.fill('#date', nextWeekday('Friday'));
await page.waitForTimeout(800);
const [guestBook] = await Promise.all([
  page.waitForResponse((r) => r.url().includes('/api/reservations') && r.request().method() === 'POST', { timeout: 15000 }),
  page.click('button[type="submit"]'),
]);
(201 === guestBook.status() || 200 === guestBook.status() ? ok : fail)(
  'guest booking accepted',
  `HTTP ${guestBook.status()}`,
);
const guestReservation = (await guestBook.json().catch(() => ({})))?.reservation ?? {};
(guestReservation.userId === null ? ok : fail)('stored without an account', `userId: ${guestReservation.userId}`);
await page.waitForTimeout(900);
const guestList = await page.locator('body').innerText();
(/nothing to prove it is yours/i.test(guestList) ? ok : fail)('the page explains what a guest booking can and cannot do');
const guestCard = page.locator('article.card').filter({ hasText: guestReservation.reference ?? 'zzz' });
(0 === (await guestCard.locator('button', { hasText: 'Cancel booking' }).count()) ? ok : fail)(
  'no cancel button for a booking the API cannot attribute to you',
);
await shot('24-guest-reservation');

console.log('\n7. console');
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
