# SRMS — Smart Restaurant Management System

Course: SODV2201 Final Project

**Status: complete.** Assignment 1 (React front end, `client/`) and Assignment 2 (Express + MySQL API,
`server/`) are both finished, and the front end now runs on the API: every screen reads and writes
MySQL through REST calls rather than `localStorage`. [docs/FINAL_PROJECT.md](docs/FINAL_PROJECT.md)
describes the integration: what moved, what deliberately stayed in the browser, and how each piece is
verified.

## Assignment 1 — what is implemented

Customer side
- Categorized menu browsing (starters, mains, desserts, beverages) with descriptions, ingredients,
  allergen/dietary tags and price.
- Search + filters (category, dietary restrictions, price range) and sorting.
- Shopping cart (add / remove / change quantity) with subtotal, delivery fee and tax.
- Checkout form (delivery or pickup) with client-side validation and an order confirmation page.
- Order history with live status updates (`pending → preparing → ready → delivered`).
- Table reservations and special-event bookings (birthday party / corporate gathering) with
  double-booking prevention and confirmation notifications.
- AI Menu Assistant chat answering questions about specials, dietary options, popularity, ingredients,
  prices and the customer's previous order. It was simulated locally in Assignment 1; it now runs on
  `POST /api/ai/ask`, which reads the live database, and falls back to the local engine only when the API
  is unreachable — saying so in the bubble when it does.
- Optional customer account: sign in to save preferences and view order history.

Admin side
- Admin dashboard gated by a role check (`customer` / `admin`).
- Menu CRUD with real-time availability toggling.
- Order monitoring and status updates.
- Reservation/event management (approve, cancel).
- Analytics: orders per day (7-day bar chart), revenue, popular items, feedback summary.

## Run and verify

The front end needs the API running. Two terminals:

```bash
cd server                       # 1. the backend
npm install
cp .env.example .env            # MYSQL_URI + JWT_SECRET
npm run db:reset                # schema + demo menu, users, orders, reservations, feedback
npm run dev                     # http://localhost:4000
```

```bash
cd client                       # 2. the front end
npm install
npm run dev                     # http://localhost:5173 (proxies /api to :4000)
npm run lint                    # oxlint (clean)
npm run check:ai                # the AI question/response pairs required by the brief
npm run build                   # production build to client/dist
npm run preview                 # serve the production build
```

Sign in from `/account` with `demo@srms.dev` (customer) or `admin@srms.dev` (admin) — password
`demo1234` for every seeded account. To put the demo data back before a recording, run `npm run db:reset`
in `server/`: the pages reload from the API, so there is nothing left to reset in the browser.

Only the cart, the dietary preference and a guest's own order/booking receipts stay in `localStorage`; the
server re-prices the cart at checkout and **refuses** a total the browser sends — the order schema is `strict`,
so `"total": 0.01` comes back as `422 VALIDATION_FAILED / Unrecognized key: "total"`, and so does a
`unitPrice` smuggled into a line item.

### The rest of the evidence

```bash
npx newman run docs/postman/SRMS.postman_collection.json              -e docs/postman/SRMS.postman_environment.json   # 87 requests, 150 assertions
npx newman run docs/postman/SRMS-demo.postman_collection.json              -e docs/postman/SRMS.postman_environment.json   # 35 requests, 57 assertions
                                                             # both re-runnable, no reset in between

cd tests/browser && npm install && npx playwright install chromium
npm run all                                                  # 113 browser checks, 6 suites
```

The browser suites drive the real interface against a running copy of the app and write into the demo
database, so run them before the last `npm run db:reset`. See [tests/browser/README.md](tests/browser/README.md).

## Backend (Assignment 2)

```bash
cd server
npm install
cp .env.example .env   # JWT_SECRET + MYSQL_URI
npm run migrate        # create the MySQL schema
npm run seed           # demo menu, users, orders, reservations, feedback
npm run dev            # http://localhost:4000
npm test               # node:test + supertest — 112 tests
npm run verify:brief   # 91 requirement checks against the running API plus direct SQL
npm run lint           # oxlint
```

`GET /api` lists the endpoints, `GET /api/health` is the service probe, `GET /api/health/db` the database
readiness probe and `GET /api/restaurant` publishes the rules a form must respect (opening hours, maximum
party size, status flow, tax rate, delivery fee). See [server/README.md](server/README.md) for the layered
structure (routes → validation → controller → service → MySQL), the schema and the single JSON error shape
used by every route.

## Repository layout

```
client/                 React + Vite frontend (Assignment 1)
  src/data              menu, tables, opening hours, seed records, AI knowledge base
  src/context           single app store (cart, orders, reservations, feedback, user, toasts)
  src/hooks             useApi, usePersistentState, useMenuFilters, useChat
  src/services          api.js (the only fetch in the app), adapters, offline AI fallback engine
  src/utils             money/total/date/validation helpers + admin analytics
  src/components        reusable prop-driven components
  src/pages             customer pages + admin/ dashboard pages
  scripts/              checkAssistant.mjs (npm run check:ai)
docs/ASSIGNMENT1.md     brief-to-code map for the customer and admin use cases, run/verify steps
docs/ASSIGNMENT2.md     backend architecture, data model, security, validation, tests, demo script
docs/FINAL_PROJECT.md   the integration: state ownership, endpoints per screen, failure handling, checks
docs/postman/           Postman collections: 35-request demo + 87-request full, both re-runnable
server/                 Node.js + Express backend (Assignment 2) — see server/README.md
tests/browser/          113 Playwright checks over the running app (its own package, see its README)
```

## Tech

React 19, Vite, React Router 7, plain CSS (design tokens in `client/src/index.css`). No UI library.
Backend: Node.js 20+, Express 5, MySQL (mysql2), zod validation, bcrypt password hashing, JWT sessions,
`node:test` + supertest. No ORM and no frontend data library: the SQL is written where it is needed and
the state is plain React.

See [docs/ASSIGNMENT1.md](docs/ASSIGNMENT1.md) for the mapping between the frontend brief and the code,
[docs/ASSIGNMENT2.md](docs/ASSIGNMENT2.md) for the backend — how a request travels through routes →
validation → controller → service → MySQL, the data model, the role rules and the 112 tests — and
[docs/FINAL_PROJECT.md](docs/FINAL_PROJECT.md) for how the two halves are joined and what each screen
calls.
