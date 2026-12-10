# Final Project — Integration: React front end on top of the Express API

Assignment 1 built the interface. Assignment 2 built the service. This phase connects them: every
piece of state the customer can see or change now lives in MySQL and travels over HTTP, and the
browser keeps only what genuinely belongs in a browser.

The two halves were written against each other on purpose — the API's response shapes were chosen so
the existing views could keep their field names, which meant no page rewrites and no "temporary
compatibility layer" left behind afterwards.

---

## 1. How a request travels

```
page (Home, Menu, Checkout…)
  └─ AppContext            one store: actions the pages call, state they read
       └─ services/api.js  the only place that calls fetch()
            └─ /api        Vite dev proxy (no CORS in development)
                 └─ Express  routes → validate(zod) → controller → service → mysql2/promise
                                    │
                            ApiError ┘  one error envelope for every failure
  └─ services/adapters.js  API shape (camelCase, ISO strings) → the view model the pages already use
```

`grep -rn "fetch(" client/src` returns `services/api.js` and nothing else. That is the point: base URL,
auth header, JSON parsing, the error envelope and the 401 handling are written once.

**In development** `VITE_API_URL` is empty, so requests go to `/api` and `vite.config.js` proxies them to
`http://localhost:4000`. Same origin, no CORS configuration, and the browser's Network tab shows the
path the server actually received.

**In production** set `VITE_API_URL` to the API origin and add the front end's origin to the server's
CORS list.

---

## 2. Who owns which state

| Data | Owner | Why |
|---|---|---|
| Menu, prices, availability | MySQL | The kitchen changes it; the price a customer is charged must be the price the server stores. |
| Orders, line items, status, feedback | MySQL | Money and audit trail. The totals are computed server-side from stored unit prices. |
| Reservations, tables, event requests | MySQL | Double-booking prevention needs row locks, which a browser cannot do. |
| Accounts, roles, favourites | MySQL | Credentials and authorisation are never the client's decision. |
| JWT | `localStorage` under `srms:token` | Survives a refresh; decoded locally only to read `exp` and `role` before the first request. |
| Cart | `localStorage` (`cart`) | A basket is one person's draft. Nothing in it is trusted: the server re-prices every line at checkout and ignores any `total` the client sends. |
| Dietary preference | `localStorage` (`preferences`) | Sent to the API *with the question* (`POST /api/ai/ask`) so recommendations respect it — see §6. |
| Guest order / reservation receipts | `localStorage` | The reference is the credential; kept locally so a guest can find their booking again. |
| Toasts, chat transcript, UI filters | memory | Disappears with the tab, as it should. |

`usePersistentState` survives in exactly five places, all of them drafts rather than records.

---

## 3. Authentication

- `POST /auth/register` and `POST /auth/login` return `{ user, token }`. The token is stored, the user is
  put in the store.
- On boot the store restores the session: the JWT is decoded locally (`readSession`) so the admin routes
  can decide whether to render before any request comes back, then `GET /auth/me` confirms it against the
  database. A token whose `exp` has passed is never sent.
- **`401` anywhere** makes `api.js` clear the token and fire a `srms:unauthorized` event; the store signs
  the user out once. No page has to handle expired sessions individually.
- `AdminLayout` gates the admin routes on the role, and the API independently refuses a customer with
  `403 ROLE_REQUIRED`. Hiding the button is courtesy; the server is the rule.

---

## 4. Menu and orders

**Menu** — `GET /menu` with the filters as query parameters (`search`, `category`, `dietary` (comma
separated), `minPrice`/`maxPrice`, `sort`, `page`). Filtering happens in SQL, not in the browser, so
"19 vegetarian dishes" means 19 rows and the facet counts come from the same query. Favourites are
`PUT /users/me/favourites`, optimistic with a rollback if the write fails.

**Checkout** — the client sends `menuItemId` and `quantity`. Nothing else about money. Subtotal, delivery
fee, 9% tax and total are computed by `pricing.js` and stored against the order, so a quote and a receipt
cannot disagree. A test asserts that a body carrying `"total": 0.01` changes nothing.

**Guest orders** — allowed, as the brief requires. A guest proves ownership with `reference + email`
(`GET /orders/reference/:ref?email=`), which is also the only way they can cancel or review it. Both are
required: the reference alone is guessable.

**Status** — `pending → preparing → ready → delivered`, with cancellation allowed up to `ready`. The legal
transitions live in one constant on the server and are published on `GET /api/restaurant`, so the admin
buttons a customer sees are the transitions the API will accept.

---

## 5. Reservations

- Time slots are built from the opening hours the server publishes, not from a copy of them.
- `GET /reservations/availability` is queried as the form is filled (debounced), so a customer sees which
  tables are free before submitting rather than after failing.
- When no `tableId` is given the server picks the **smallest free table that fits** — free meaning it was
  excluded by an overlap query first. An earlier version picked the smallest table and then discovered it
  was taken, which surfaced as a 409 for a booking that should never have been offered.
- The insert runs inside a transaction with `SELECT … FOR UPDATE`, so two customers taking the last table
  at the same instant produce one winner and one clean `409 TABLE_TAKEN`. Eight parallel bookings is a
  test, not a theory; the transaction restarts on a deadlock (`ER_LOCK_DEADLOCK`) rather than returning a
  500.
- **A reservation has no guest lookup.** Orders have `reference + email`; bookings do not, and inventing a
  weaker proof would be the actual defect. Guests keep their locally stored receipt and the page says so
  plainly instead of pretending.

---

## 6. AI assistant

The assistant is a rule-based intent router over live SQL, not a memorised list of answers — the same six
questions give different answers as the data changes.

- `POST /api/ai/ask { question, preferences? }` → `{ intent, text, sources, suggestedQuestions }`.
- The answer names the tables it read from, printed under the bubble. "Trust me" is not a provenance.
- Personal questions (`"what did I order last time?"`, `"where is my ORD-1001?"`) are answered only for
  the owner of the token; the same question from a stranger gets a different, correct answer.
- **The saved dietary preference is an input to the question, not a filter on the answer.** "What do you
  recommend?" from a customer with `vegan` saved ranks popularity *among the vegan dishes*; the test
  asserts the named dish appears in the menu API's own vegan list rather than matching a sentence.
- Optional external model: set `OPENAI_API_KEY` (plus `AI_BASE_URL` / `AI_MODEL`). Without a key every AI
  path falls back to local, explainable rules, so nothing about the demo depends on a provider.
- If the API is unreachable the panel still answers, using the Assignment 1 rule engine — and the bubble
  says in bold that this answer came from the page rather than the database. A silent fallback to stale
  data is worse than no answer.

Feedback sentiment works the same way: a local lexicon that reports the words that made it positive or
negative, with an optional model call for the written brief.

---

## 7. Facts the front end used to get wrong

`GET /api/restaurant` publishes opening hours, maximum party size, reservation types and statuses, table
areas, the order status flow, and the money (`taxRate`, `deliveryFee`, `freeDeliveryFrom`) plus the waiting
times.

This exists because the front end kept its own copy of these facts and drifted: it advertised Sunday from
12:30 while the booking rule refused anything before 16:00, and Friday closing at 23:30 against the
server's 23:00. Nobody noticed until a customer got a 422 they could not explain. Two tests close that
gap: the published figures are compared with the constants `orderService` totals a basket with, and a
booking is placed exactly at the advertised opening time (accepted) and half an hour earlier (refused,
quoting that same window).

When that endpoint is unavailable the Home page shows **no** opening hours, plus a retry. A confidently
wrong timetable is worse than an absent one.

---

## 8. Failure is a state, not an exception

- `AsyncState` gives every server-backed screen the same three states: loading, failed (with the error's
  own message and a Try again), empty. Without it a failed request silently looks like "no data".
- Every failure — network, HTTP, malformed JSON — becomes one `ApiError` with `status`, `code`, `message`
  and `details`. Forms read `error.fieldErrors` to put the server's message on the input that caused it.
  A `409` carries an object of context instead of a field list, which is why the shape is checked first.
- `api.js` announces reachability on `srms:connection`; one banner at the top of the shell says the server
  cannot be reached, with a **Check again** button that pings `/health` instead of reloading the page and
  losing what was typed. Twenty screens each saying "this did not load" cannot answer the question being
  asked: is the restaurant out of data, or is the backend not running?

---

## 9. Run it

```bash
# 1. API   (terminal 1)
cd server
npm install
cp .env.example .env          # MYSQL_URI + JWT_SECRET
npm run db:reset              # schema + demo data (or: npm run migrate && npm run seed)
npm run dev                   # http://localhost:4000

# 2. Front end   (terminal 2)
cd client
npm install
npm run dev                   # http://localhost:5173  (proxies /api → :4000)
```

| Account | Password | Role |
|---|---|---|
| `demo@srms.dev` | `demo1234` | customer |
| `admin@srms.dev` | `demo1234` | admin |
| `ana@example.com` | `demo1234` | customer |

Production build: `npm run build` in `client/` writes `client/dist`; serve it with any static host and
point `VITE_API_URL` at the API. `npm run preview` serves the build locally against the same proxy.

Postman collections are in `docs/postman/` (see `server/README.md` for the walkthrough): import
`SRMS.postman_environment.json` first, then the collection, and run top to bottom — the setup requests log
in both roles and store the tokens. Both collections are safe to run repeatedly on the same database.

---

## 10. Verification

| Check | Result |
|---|---|
| `cd server && npm test` | **112 passing** (auth, users, menu, orders, reservations, events, admin, AI, pricing, MySQL design) |
| `cd server && npm run verify:brief` | **91/91** requirement checks against the running API plus direct SQL — re-runnable: booking dates come from the run and every record it creates is deleted afterwards |
| `cd client && npm run check:ai` | the brief's question/response pairs, against the offline fallback engine |
| Postman, full collection | **87 requests, 150 assertions, 0 failures** — Newman, three consecutive runs on the same database, with the environment selected and without it |
| Postman, demo collection | **35 requests, 57 assertions, 0 failures**, same |
| Browser, `e2e` | 22 checks — browse, filter, cart, checkout, confirmation, order history, review |
| Browser, `guest` | 19 checks — ordering, lookup, **review**, cancel by reference + email |
| Browser, `reservations` | 23 checks — availability, booking, conflict message, cancel, admin approve |
| Browser, `admin` | 21 checks — aggregates, order/reservation queues, reviews, role enforcement |
| Browser, `ai` | 15 checks — each of the six required questions matched against live data, preference-aware recommendation, offline fallback |
| Browser, `venue` | 11 checks — advertised hours/charges equal the server's, outage behaviour |
| `cd client && npm run lint` / `npm run build` | clean / ≈190 ms |

The suites live in `tests/browser/`, as their own package so that `npm test` in `server/` never has to download
a browser: `cd tests/browser && npm install && npx playwright install chromium && npm run all` prints
`111/111 browser checks passed across 6 suites`. They write into the live demo database, so run
`npm run db:reset` afterwards.

The browser suites assert against the database or the API rather than against fixed strings: the special
the assistant names is compared with `GET /menu?todaySpecial=true`, the recommended dish with
`GET /menu?dietary=vegan`, and the opening hours on the page with `GET /api/restaurant`. Re-seed and re-run;
the assertions still hold because they are about agreement, not about memorised values.

**Three defects only the browser found.** (1) A data-driven page rendering blank while the build and the linter
stayed green — children of the three-state component are constructed even when they are not rendered, so a card
dereferenced data still in flight. (2) `todayISODate()` taking the date off a UTC timestamp, which made the
booking form's minimum date tomorrow from 20:00 local onwards — tonight unbookable exactly when dinner gets
booked. (3) The guest review: `POST /orders/reference/:reference/feedback` had accepted a guest review since the
backend was written, but `Orders.jsx` rendered the *Leave feedback* button behind `user && …`, so no guest was
ever offered it — and the browser suite had asserted `a guest order offers no review button` as if the missing
feature were the rule. The suite now asserts the round trip (POST → review on the card → second review refused
409) and the dead-end *Leave feedback* link on the confirmation page became the same form. What it says about
assertions written before the behaviour exists: they do not just fail to catch a gap, they protect it.

---

## 11. Known limits

- Reservation uploads, payment and email are out of scope; a booking is confirmed inside the system only.
- Allergen information comes from the dish's dietary tags. It is a guide, the page says so, and the
  assistant is instructed to tell customers to speak to the team about a real allergy.
- A reservation cannot be looked up by a guest (no proof of ownership exists for bookings).
- The AI is deterministic rules with SQL behind them, with an optional model. It is intentionally honest
  about what it cannot answer rather than generative about it.
- The cart is deliberately not server-side: it is a draft, and the only price that matters is the one the
  server computes when the order is placed.
