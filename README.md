# ✦ Starsplit

[![Tests](https://github.com/Karthik705/starsplit/actions/workflows/tests.yml/badge.svg)](https://github.com/Karthik705/starsplit/actions/workflows/tests.yml)

**Live demo:** [starsplit.onrender.com](https://starsplit.onrender.com) (click **Explore a demo trip, no sign-up** to land in a populated group as a guest; on the free tier the first visit after a quiet period takes about a minute to wake the server)

Split expenses with friends, and watch the tangled web of IOUs **untangle into a constellation**.

Most expense splitters show you a list of numbers. Starsplit turns each group into a night sky: every person is a star, every debt is a glowing line flowing from debtor to creditor. Flip the **Tangled ↔ Untangled** toggle and the raw who-owes-who web collapses into the minimum number of payments that settles everyone.

On top of that: **snap a bill and split it by who ate what**, **type expenses like a text message**, see **who should pay next** to keep the group square, get a **budget forecast** for the trip, pay in **any currency**, and settle each payment with **one UPI scan**.

[![18-second promo: the demo trip's debts untangle from 7 IOUs to 3 payments (click to play)](public/media/starsplit-promo.jpg)](public/media/starsplit-promo.mp4)

*The promo video above is made in code with [Remotion](https://www.remotion.dev) (see [`video/`](video/)), and plays on the landing page.*

![Untangled view: the demo trip settles in 3 payments across 2 independent circles](docs/group.png)

| Split a bill by items | Settle with one UPI scan |
|---|---|
| ![Item-by-item split with tax shared in proportion](docs/items.png) | ![UPI QR code with the amount filled in](docs/upi.png) |
| **Who pays next** | **Budget forecast** |
| ![Who should pay the next bill](docs/who-pays-next.png) | ![Budget forecast with an 80% range](docs/insights.png) |

![Landing page](docs/landing.png)

## What makes it different

**1. The provably fewest payments.** Most expense apps settle up *greedily*: match the biggest debtor with the biggest creditor, repeat. That never needs more than *n − 1* payments, but it often isn't the minimum. Starsplit computes the **exact optimum**.

The key observation: if the *k* people with a non-zero balance can be split into *m* groups whose balances each sum to zero, every group can settle on its own in *(size − 1)* payments, for *k − m* in total, and no plan can do better. So the minimum number of payments is *k − (largest zero-sum partition)*. That problem is NP-hard in general, but a group has at most 12 people, so a DP over all 2^k subsets solves it exactly in milliseconds:

```
dp[mask] = max over i in mask of dp[mask without i]   (+1 if mask's balances sum to 0)
```

Walking back from the full set, the zero-sum masks along the best path are nested; their differences are the groups. See [`settlePlan` in src/shared/ledger.mjs](src/shared/ledger.mjs). The tests check it against a brute-force search on 300 random ledgers, and show a case where greedy needs 4 payments and Starsplit needs 3.

**2. The sky splits into circles.** Those zero-sum groups are shown, not just computed. In the *Untangled* view each one becomes its own sub-constellation inside a coloured nebula, and the payment list is grouped by circle: "Rohan, Isha and Kabir can settle among themselves." The demo trip is built so that greedy would need 4 payments and the app shows why 3 is enough.

**3. Bills split by what people actually had.** Pick *Items*, list the lines (or **scan the bill**: Gemini reads the photo into items, tax and tip), and tap who had each dish. Shared dishes split evenly among the people who had them; tax, service, tip and discounts are shared **in proportion to what each person ordered**, and the shares still add up to the total to the paisa (one largest-remainder allocation over the item subtotals, see [`splitByItems`](src/shared/smart.mjs)). The model only *proposes*: the items land in the editor for you to check, and the app warns when they don't add up to the printed total.

**4. Who should pay next.** Before the next shared bill, Starsplit simulates every possible payer, re-runs the exact settle-up for each, and suggests the one that leaves the fewest payments and the least money outstanding, so the group can stay square as it goes instead of facing a big settle-up at the end ([`whoPaysNext`](src/shared/smart.mjs)).

**5. A budget that looks ahead.** Set a budget and trip dates and the Insights tab projects where you'll land: a burn rate that weighs recent days more (an exponentially weighted average, half-life 3 days), an 80% range of ±1.28·σ·√(days left), the date the money runs out, and an *on track / could be tight / heading over* status ([`forecastBudget`](src/shared/smart.mjs)).

**6. Type it like a text.** "Dinner 2.4k paid by Isha, split with Rohan and Kabir except Meera" becomes a filled-in expense. With a `GEMINI_API_KEY` the sentence goes to Gemini with a strict JSON schema; the server then **checks every name against the group** (a typo can't invent a person; unknown names are flagged), and without a key, or if the model fails, a rule-based parser ([`quickparse.mjs`](src/shared/quickparse.mjs)) handles amounts like "2.4k", "paid by X" / "X covered", "with / except / everyone", "yesterday" and weekdays.

**7. A time machine for the ledger.** Balances are never stored: they're derived from the ledger (expenses + payments), the single source of truth. So any moment of the trip can be rebuilt exactly. Press ▶ under the constellation, or scrub the slider, and watch the debts form entry by entry. The browser imports the *same* `ledger.mjs` module the server runs, so the replay can't disagree with the server.

## Features

- **Deep-space design**: a canvas starfield with parallax, twinkling and shooting stars that streaks into hyperspace on every page change; frosted-glass cards with a light that follows the pointer; scroll-triggered reveals, count-ups, 3D tilt and magnetic buttons; View Transitions between pages. All of it honours `prefers-reduced-motion`.
- **A landing page you can play with**: every feature has a live demo that runs in the browser with the same shared modules as the server (type a sentence and watch it parse, reassign dishes on a bill, drag the next-bill slider, change the budget, scan a UPI QR).
- **Item-by-item bills** with **receipt scanning** (Gemini, optional), tax/tip/discount shared in proportion to what each person ordered.
- **Natural-language entry** ("Cab 650 yesterday, Meera paid"), with Gemini or a rule-based fallback, opening a prefilled form to check.
- **Multi-currency**: log an expense in USD, EUR, THB… and it's converted to the group's currency at the European Central Bank rate for that day ([Frankfurter API](https://frankfurter.dev)), keeping the original amount on the entry.
- **UPI settle-up**: add a UPI ID to a person and every payment to them gets a QR code and a `upi://pay` link with the amount filled in (INR groups).
- **Who pays next** and a **budget forecast** (see above).
- **Accounts**: sign up / log in with email and password. Passwords are hashed with scrypt, sessions are random tokens in an httpOnly, SameSite cookie (only a SHA-256 of the token is stored), login is rate-limited and timing-safe. Your groups are saved to your account; opening an invite code adds that group to it.
- **Sign in with Google** (OAuth 2.0 authorization-code flow with a state cookie, no SDK) and **forgot password** (single-use, 30-minute reset links emailed via Resend; resetting signs out all other sessions).
- **Landing page** for visitors, with a one-click **guest demo** (a throwaway 2-day guest account, no password), and a personal dashboard of your groups once logged in.
- **Manage people**: rename the group, add, rename or remove people (removal is blocked while someone is part of an expense).
- **Undo** for deleted expenses and payments, a searchable ledger grouped by day, and an installable web app (manifest + icon).
- Create a group ("constellation") with a shareable 6-character code that friends can open to join.
- **Five ways to split**: equally, exact amounts, percentages, shares (e.g. 2 nights vs 1 night), or by items, with live per-person previews. Edit any expense afterwards.
- **Interactive constellation**: drag the stars around; comets flow along each debt; star size and glow reflect balance. Layout is remembered per group.
- **Tangled ↔ Untangled** toggle: raw who-owes-who vs. the minimum set of payments (min-cash-flow).
- **Insights**: spending by category (donut), cumulative spending over time (hover crosshair), and paid-vs-used per person.
- **Wrapped**: Spotify-style awards for the trip (The Backbone, Biggest Appetite, Priciest Moment…).
- **Live sync**: open the same code on two devices and changes appear instantly (server-sent events).
- One-click "Mark paid" settlements with a celebration when everyone is square, CSV export, and a copy-paste settle-up message for the group chat.
- "Try a demo trip" button, deep links (`#/g/CODE/insights`), responsive, respects `prefers-reduced-motion`.

## Tech stack

| Layer    | Choice |
|----------|--------|
| Backend  | Node.js + Express (REST JSON API) |
| Database | SQLite / libSQL via `@libsql/client`: a local file in development, a hosted [Turso](https://turso.tech) database in production |
| Frontend | Vanilla JS, hash routing, hand-written SVG, canvas and CSS (no build step) |
| AI       | Google Gemini (REST, JSON mode with a response schema), optional; everything has a non-AI path |
| Video    | [Remotion](https://www.remotion.dev) (React → MP4), in `video/` |
| Realtime | Server-sent events (`EventSource`), no WebSocket library needed |
| Tests    | `node:test` (unit tests for money logic + API integration tests) |

## Run it

Requires **Node 22.13+**.

```bash
npm install
npm start        # http://localhost:3000
npm test         # 32 tests: money logic (incl. brute-force check of the exact settle-up), the smart features and the HTTP API
```

To re-render the promo video:

```bash
cd video && npm install
npx remotion studio     # preview and tweak
npx remotion render StarsplitPromo ../public/media/starsplit-promo.mp4
```

## How it works

- **Money is stored as integer cents** so there is no floating-point drift. Every split mode goes through one largest-remainder allocator, so shares always sum exactly to the total ([src/shared/ledger.mjs](src/shared/ledger.mjs)).
- **Charts are hand-written SVG.** Category colours come from a palette checked for colour-blind separation and contrast on the dark background; every chart has hover tooltips and its numbers are also shown as text.
- **Balance** = what you paid − your share of everything. Balances always sum to zero.
- **Tangled view**: direct pairwise debts, netted per pair.
- **Untangled view**: the exact minimum number of payments (see *What makes it different*), with greedy min-cash-flow used inside each circle and as a fallback above 18 people.
- **Settling up** is stored as a `payment` entry, so balances stay derived from one source of truth (the ledger) and deleting an entry just works.
- Multi-step writes (expense + its splits) run in a SQL transaction; the server validates all input and returns clear 4xx errors.

## API

Everything except `/api/auth/*` requires a logged-in session.

| Method | Route | Purpose |
|--------|-------|---------|
| POST   | `/api/auth/signup` | Create account `{name, email, password}`, sets session cookie |
| POST   | `/api/auth/login` | Log in `{email, password}` |
| POST   | `/api/auth/logout` | End the session |
| POST   | `/api/auth/forgot` | Email a reset link `{email}` (same answer whether or not the account exists) |
| POST   | `/api/auth/reset` | Set a new password `{token, password}` |
| POST   | `/api/auth/guest` | Start a 2-day guest session (rate-limited), used by the landing page demo |
| GET    | `/api/auth/google` | Start Sign in with Google |
| GET    | `/api/auth/me` | Current user or `null` |
| GET    | `/api/me/groups` | Your groups with totals |
| DELETE | `/api/me/groups/:code` | Remove a group from your account |
| POST   | `/api/groups` | Create group `{name, currency, members[]}` → `{code}` |
| GET    | `/api/groups/:code` | Members, ledger, balances, raw and simplified debts |
| PATCH  | `/api/groups/:code` | Update `{name, budget, start_on, end_on}` (any subset) |
| POST   | `/api/groups/:code/members` | Add a person |
| PATCH  | `/api/groups/:code/members/:id` | Rename a person and/or set their UPI ID `{name, upi}` |
| DELETE | `/api/groups/:code/members/:id` | Remove a person (only if not in any expense) |
| POST   | `/api/groups/:code/expenses` | Add expense `{description, amount, paidBy, category, date, splitType, split, currency?}`; with `splitType: "items"` send `{items: [{name, price, members}], extras}` instead of `amount`/`split` |
| PUT    | `/api/groups/:code/expenses/:id` | Edit an expense (same body) |
| GET    | `/api/groups/:code/events` | Server-sent events stream for live updates |
| POST   | `/api/groups/:code/parse` | Sentence → draft expense `{text, today}` → `{draft, source: "gemini" \| "rules"}` |
| POST   | `/api/receipts/parse` | Bill photo (data URL) or text → `{merchant, items, extras_cents, total_cents, adds_up}` (needs `GEMINI_API_KEY`) |
| POST   | `/api/groups/:code/settle` | Record payment `{from, to, amount}` |
| DELETE | `/api/groups/:code/expenses/:id` | Remove an entry |

## Configuration

All optional locally (see `.env.example`):

| Variable | Purpose |
|----------|---------|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Hosted database; without them a local SQLite file is used |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Enables "Continue with Google" |
| `RESEND_API_KEY`, `MAIL_FROM` | Sends reset emails; without it they're printed to the console |
| `APP_URL` | Public URL used in emails and the OAuth redirect |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Enables receipt scanning and Gemini sentence parsing (model defaults to `gemini-flash-latest`); without it the rule-based parser is used |

## Deploy

The app is a single Node process. It uses a hosted libSQL database (Turso) when `TURSO_DATABASE_URL` is set and a local SQLite file otherwise, so any host that runs Node works.

- **Render**: `render.yaml` is included (free plan, health check at `/healthz`). With `TURSO_DATABASE_URL` set, data lives in Turso and survives redeploys on Render's ephemeral disk; without it, attach a persistent disk and set `DB_FILE=/var/data/starsplit.db`.
- **Docker**: `docker build -t starsplit . && docker run -p 3000:3000 -v starsplit-data:/data starsplit`

Production notes: per-IP rate limiting on writes, security headers, `trust proxy` for correct client IPs, and SSE responses are unbuffered so live sync works behind proxies.

## Project layout

```
src/
  server.js      Entry point (listen, graceful shutdown)
  app.js         Express setup: headers, static files, error handling
  auth.js        Accounts, password hashing, sessions
  routes.js      REST routes for groups, members and the ledger
  store.js       Prepared SQL queries + derived group state
  validate.js    Input cleaning and expense parsing
  shared/ledger.mjs  Pure money logic: splits, balances, exact settle-up (shared with the browser)
  shared/smart.mjs   Item splits, who-pays-next, budget forecast, UPI links (shared with the browser)
  shared/quickparse.mjs  Rule-based sentence parser (shared with the browser)
  ai.js          Gemini calls: receipt reading and sentence parsing, with validation
  fx.js          Exchange rates (ECB via Frankfurter), cached
  balance.js     CommonJS re-export of shared/ledger.mjs
  live.js        Server-sent events rooms
  db.js          SQLite schema + transaction helper
public/
  index.html     Shell
  css/           tokens, base, glass, components, home, group, charts, sheet,
                 landing, features, responsive
  media/         Promo video and poster
  js/            ES modules: main (router), cosmos (starfield), motion (reveals, tilt),
                 home, group, sky, constellation, timeline (time machine), insights,
                 wrapped, expense-sheet, smart-ui, people-sheet, landing, demo-data,
                 auth-page, actions, ui, util
video/           Remotion project for the promo video
test/            balance.test.js, api.test.js, smart.test.js, features.test.js
```

## Ideas for next steps

Offline queueing of edits, recurring expenses, and settling up across several groups at once.

## License

MIT, see [LICENSE](LICENSE).
