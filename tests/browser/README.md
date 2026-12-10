# Browser checks (Playwright)

These drive the **real interface** in Chromium against a running copy of the app: they click the buttons a
customer clicks, read what the page actually renders, and compare it with what the API and MySQL say — not with
strings copied into the test.

They are a separate package on purpose. Playwright's browser download is ~150 MB and nothing in the application
depends on it, so `npm test` in `server/` stays runnable on its own.

## Run them

```bash
# 1. the system under test
cd server && npm run db:reset && npm run dev        # API on :4000
cd ../client && npm run dev                          # Vite on :5173

# 2. the checks
cd ../tests/browser
npm install
npx playwright install chromium
npm run all                                          # or: node ai.mjs
```

Point them somewhere else with `BASE_URL=http://localhost:4173 node e2e.mjs`. Screenshots land in `.shots/`.

**They write into the live database** — they place orders, book tables and leave reviews. Run
`npm run db:reset` in `server/` afterwards if you want the seeded figures back.

## What each suite proves

| Suite | Checks | Covers |
|---|---|---|
| `e2e.mjs` | 24 | browse → filter → cart → checkout → confirmation → order history → review |
| `guest.mjs` | 19 | ordering with no account, lookup by reference + email, review through the reference route (duplicate refused), cancel, wrong email refused |
| `reservations.mjs` | 23 | slots built from the server's hours, debounced availability, a booking, the conflict message, closed days, cancel |
| `admin.mjs` | 21 | aggregates, order and booking queues, sentiment, role gate (`/admin` refused for a customer) |
| `ai.mjs` | 15 | each of the six required questions against live data, preference-aware recommendation, the labelled offline fallback |
| `venue.mjs` | 11 | the hours and charges on the home page equal `GET /api/restaurant`, and nothing is shown when the API is down |

## Why some assertions look odd

- Several checks assert **agreement between two sources** rather than a value: the vegetarian count against
  `GET /menu?dietary=vegetarian`, the page's timetable against `GET /api/restaurant`, the assistant's special
  against `GET /menu?todaySpecial=true`. Re-seed the database and they still hold.
- Some assert that the page has *cards on it*, not just that a request returned 200. That style exists because a
  crash the build and the linter were both silent about was only visible this way: children of the three-state
  component are constructed whether or not they render, so a card dereferenced data still in flight and the page
  went blank.
