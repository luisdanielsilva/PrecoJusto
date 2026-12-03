# Preços: Build Plan

*Grocery price tracker: iPhone web app, a backend, and later a community in Braga.*
*Also published as idea VC-013 at <https://www.singleuseapps.com/vibecodingideas/>.*

> 🛒 **Preços is a grocery price tracker for the supermarket aisle.** Scan a
> barcode on an iPhone and see, on one screen, today's online price at the
> chain you're standing in, what you paid for it before, and how its price
> has moved over the months.

Shelf prices change quietly. A product that was 0,99 € in spring is 1,19 €
in autumn, and nobody remembers the old number at the shelf. The chains
publish their prices online, but nobody checks a website between the milk
and the bread. Preços puts both numbers in your hand at the moment you
decide: **the price online today** and **the price you actually paid
before**. Each purchase you confirm adds a real paid price to the history.

The two kinds of price are never mixed. Online prices are read from the
chains' websites once a day. Paid prices are what you confirmed at the
shelf, and they are the source of truth.

It's built in two parts. **Part 1 is a private app for one household**
(two people, two iPhones). **Part 2 opens it to a community, starting in
Braga:** every price someone saves for themselves also lands in a shared
pool, and the pool shows where a basket is cheapest, chain by chain and
month by month. Nobody is asked to do data entry for strangers; the
shared data is a side effect of people tracking their own shopping.

The work is split into **124 small steps**, each one a GitHub issue
("001. …" to "124. …") that can be tested on its own. See **Build Plan**
below.

---

## 🎯 What a Scan Shows

- 🏷️ the **current online price** at the chain you're in, filled in automatically
- 🧾 what **you paid** before: last, lowest and average
- 📈 how the price **has changed**, e.g. "▲ 21% vs 6 months ago"
- 📊 a **graph** of the price at each chain over time

When you buy it, you confirm the price (or correct it) and it's saved as a
**paid** price, kept separate from the prices read online.

On top of single products, Preços knows your **usual basket** and tells
you where it's cheapest: by **email** every week, when something you buy
gets cheaper, and **when you're near a shop**.

---

## ⚙️ How It Works

```
2 iPhones (Safari PWA)                      VPS
┌─────────────────────┐   Tailscale HTTPS   ┌──────────────────────────────────────┐
│ camera → barcode    │ ──────────────────▶ │ App server (API + static files)      │
│ GPS → nearest store │                     │   └─ SQLite database                 │
│  (stays on phone)   │                     │                                      │
│ offline queue       │ ◀────────────────── │ Matcher (headless Claude + price MCP)│
│ price box + graph   │                     │   returns JSON only; a script checks │
└─────────────────────┘                     │   it and writes it                   │
                                            │                                      │
                                            │ Daily tracker (timer, plain HTTP)    │
                                            │ Emails (Resend)                      │
                                            └──────────────────────────────────────┘
                                                 │            │            │
                                         Open Food Facts  price MCP   Continente /
                                         OpenStreetMap                Pingo Doce sites
```

**Five parts:**

1. **App server**: serves the web app and a small JSON API, and owns the database.
2. **Matcher**: a headless Claude run (`claude -p`) that may only use the price MCP's tools. It returns JSON; a separate script validates it and writes it. It never calls URLs or touches the database itself.
3. **Daily tracker**: a timer that fetches each matched product page and records the price.
4. **Emails**: the weekly basket email, price-drop emails and job-failure alerts.
5. **Web app**: scanner, product screen, price entry with an offline queue, history, graph, usual basket.

---

## 🧭 Decisions So Far

| Topic | Decision | Why |
|---|---|---|
| 📱 Phone app | **Web app (PWA)** in Safari, added to the home screen | No Xcode, no Apple account, works today. A native shell only for near-shop alerts (step 095) |
| 👥 Users in Part 1 | **Two people**, both on iPhone | Every purchase records who made it, from the first day |
| 🔐 Access in Part 1 | **Tailscale** (`tailscale serve`) with HTTPS on a `.ts.net` address. The user comes from Tailscale's identity header, or a one-time "who are you?" choice | Safari needs HTTPS for the camera and GPS. Only your own devices can reach it, so no login is needed yet |
| 🖥️ Backend | **Node 22 + Express + SQLite** (better-sqlite3), on the VPS, systemd services kept in the repo | Same stack as the portfolio tracker |
| 📷 Barcode scanning | Phone camera via a JavaScript scanning library (Safari has no built-in detector) | Tested first, in step 008 |
| 🔢 Barcodes | Check digit verified; EAN-8, EAN-13 and UPC-A normalised to one form; in-store codes (starting with 2 or 02, e.g. weighed fruit) rejected | Wrong or shop-internal codes would pollute the data |
| 🥫 Product details | **Open Food Facts** API: name, brand, pack size, photo, category, Nutri-Score | Free, keyed by barcode. Credited on screen |
| 🔗 Barcode → chain product | **Headless Claude + a price MCP**, once per new product | The first MCP (Cesta) was locked out of Continente; its replacement is still to be chosen, so nothing depends on one MCP |
| 📅 Daily price history | **Plain script** (no AI) reading each matched product page once a day | Free and light. Whether the chains allow it is tested first (steps 024 to 026) |
| 📍 Store detection | **GPS + OpenStreetMap**: nearest supermarket within ~200 m, **worked out on the phone** | The position never leaves the phone |
| 🏪 Chains with online prices | **Continente, Pingo Doce** | Lidl, Aldi and Mercadona publish no full online price list; for those only paid and community prices exist |
| 📶 No signal in the shop | Prices are saved on the phone first and sent later, exactly once | Supermarkets often have poor signal |
| 💶 Money | Stored as **integer cents** | No rounding errors |
| 🗣️ App language | **Portuguese (pt-PT)**: dates as dd/mm/aa, prices as 1,05 € | |
| 👆 Touch only | No hover anywhere: every detail opens with a tap | It's a phone app |
| ✉️ Email | The existing **Resend** setup | Already sends the portfolio tracker's email |
| 🏷️ Names | App "Preços", repo "PrecoJusto", later public at `singleuseapps.com/precojusto` | |
| 📜 Licence | **MIT** | Anyone may use and change the code, but must keep the author's name |

---

## 🚶 User Flows

### Scan in the shop (the main flow)

1. Open the app → tap **Digitalizar** → point the camera at the barcode.
2. The phone works out which supermarket you're in and pre-selects the **store**.
3. The product screen shows the photo, name, brand and size, the **online price at each chain** with a trend vs ~6 months ago, what you both paid before, and a **price box prefilled** with the online price of the chain you're in.
4. Compare it with the shelf. Same price → tap **Guardar preço**. Different → type the shelf price → **Guardar preço**.
5. It's saved as a **paid** price, with who, store and date. Without signal it waits on the phone and is sent later.

### First time a product is scanned

1. The product is created and its details are fetched from Open Food Facts.
2. If Open Food Facts doesn't know it, the app asks for the name once.
3. The matcher starts in the background; the screen shows "a procurar…" for each chain.
4. About a minute later the online prices appear, and the screen refreshes itself.

### Wrong match

- Each chain shows the product it matched. **"Produto errado?"** rejects that match and deletes its online prices; the same product is never proposed again.

### At home

- Browse recent purchases from both of you and open any product for history and the graph.
- Check **O meu cabaz** (your usual basket) and where it's cheapest this week.

---

## 🛒 Usual Basket and Notifications

**Your usual basket** is worked out from what you've bought at least
twice in the last 90 days, and you can add or remove items. Its cost is
compared per chain, using only chains that have at least 80% of its
items.

| Channel | What you get | Needs |
|---|---|---|
| ✉️ Weekly email | Where your usual basket is cheapest this week, how much you'd save, the biggest differences | Nothing extra |
| ✉️ Price-drop email | Items in your basket that got at least 10% and 0,20 € cheaper; at most one email a day | Nothing extra |
| 🏪 Banner in the app | Opened near a store: "4 items are cheaper here, 3 are cheaper at Pingo Doce" | Location while the app is open |
| 🔔 Push before you shop | Learned from your usual shopping time: a push 30 minutes before it | Web push (iPhone home-screen app) |
| 📍 Alert when approaching a shop | A notification as you walk up to a store, once per store per day | **A native app** (see below) |

**Why the last one needs a native app.** A web app can't use your
location in the background; it only sees where you are while it's open
on screen. An iPhone app can watch up to 20 places (geofences) and wake
up when you enter one. That needs an Apple developer account (99 $/year),
App Store review, and Android's Play account (25 $) for Android users. It
would be a thin native shell (Capacitor) around the same web app. Whether
to do it is decided in step 095.

**Rules:** every channel is opt-in, with quiet hours and one-click
unsubscribe in every email. Your location stays on the phone; the phone
only asks the server about the store it's near. In Part 2 these
notifications are **for contributors only**.

---

## 🗄️ Data Model (SQLite)

| Table | Columns | Notes |
|---|---|---|
| `users` | `id` · `name` · `tailscale_login` · `email` · `created_at` | Both users from day 1. Names are added on the server, never committed |
| `stores` | `id` (OpenStreetMap id) · `chain` · `name` · `city` · `lat` · `lon` · `address` · `outline` · `updated_at` | Loaded from OpenStreetMap, refreshed weekly |
| `products` | `ean` (PK) · `name` · `brand` · `quantity` · `category` · `image_url` · `nutriscore` · `off_status` · `name_source` · `created_at` | One row per barcode |
| `purchases` | `id` · `client_id` · `user_id` · `ean` · `store_id` · `price_cents` · `day` · `prefill_accepted` · `created_at` · `deleted_at` | **Paid** prices. `client_id` is set on the phone, so an offline save is never stored twice. Never overwritten |
| `chain_links` | `ean` · `chain` · `pid` · `url` · `name` · `size` · `status` · `note` · `fail_count` · `last_error` · `last_check` | Which product at each chain matches the barcode. `status` is `pending`, `matched` or `not_found` |
| `online_prices` | `ean` · `chain` · `day` · `price_cents` · `old_price_cents` · `promo` · `source` | At most **one per product, chain and day**; a rerun overwrites it |
| `job_runs` | `job` · `started_at` · `ended_at` · `counts` · `result` | Every tracker, matcher and backup run |
| `notification_settings` | `user_id` · `channel` · `enabled` · `quiet_from` · `quiet_to` | One row per user and channel |

- Later: `price_per_unit` (€/kg, €/L) once pack sizes are parsed.

---

## 🔌 API

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/scan` | Validate a barcode and create the product on first scan (safe to repeat). Starts the matcher |
| GET | `/api/product/{ean}` | Product + matches + online prices + paid prices and stats. Only reads |
| POST | `/api/product/{ean}/name` | Name an unknown product |
| POST | `/api/purchase` | Save a paid price `{client_id, ean, store_id, price, day}` |
| DELETE | `/api/purchase/{id}` | Delete your own paid price |
| GET | `/api/recent` | Recent purchases from both users |
| GET | `/api/stores` | Store list (the phone works out the nearest one) |
| GET | `/api/me` | Who this phone is |
| GET | `/api/pending` | Matcher work list (local only) |

The server listens on `127.0.0.1` only, so in Part 1 Tailscale is the
only way in.

---

## 🔎 Matching and Price Collection

### Matcher (headless Claude + a price MCP)

- **Trigger:** a new product, a renamed product, or a link that keeps failing. Also an hourly timer as a safety net, which exits without starting Claude when there's nothing to do.
- **Search:** by brand + name + size, checking the top 1–3 results.
- **Continente:** accept only if a listed EAN equals ours.
- **Pingo Doce** (lists no EAN): same brand, same variant **and** same pack size.
- **Never match a multipack to a single unit.** When in doubt → `not_found`.
- **Safety:** Claude may only use the MCP's tools (no shell, no `curl`), turns are capped, and a lock file allows one run at a time. It returns JSON; a plain script checks the schema, the shop's host, the EAN rule and the price range before writing anything.
- **Which MCP:** Cesta, the first choice, was locked out of Continente. A replacement is being chosen; nothing else in the plan depends on which one.
- **Who pays:** in Part 1 it runs on the owner's Claude subscription. Before Part 2 opens to strangers it moves to the Claude API with a monthly spending cap.

### Daily tracker (no AI)

- Runs once a day (around 07:15) from a systemd timer.
- For each matched link: one plain HTTP request, a 4–12 s pause between requests, a daily cap, normal browser headers.
- Reads the price in this order: the shop's embedded product data (`data-product-tile-impression` on Continente, `data-gtm-info` on Pingo Doce), then standard JSON-LD, then meta tags.
- Detects promotions (a struck-through old price).
- Stops a chain for the day at the first block (403, 429, captcha).
- After **2 failures in a row** a link goes back to the matcher.
- A `--test <url>` mode checks one page by hand.

### Will the chains allow it?

Cesta being locked out of Continente is a warning that Continente may
block our server too. That's why the first steps after the shopping
trip are tests: reading prices on three different days, and how many
pages a day are tolerated. If Continente blocks us, Part 1 still works
with Pingo Doce, your paid prices and (in Part 2) community prices.

---

## 🚧 Build Plan

**124 steps, one GitHub issue each**, grouped into milestones. Each step
can be tested on its own; steps marked 📱 need a check on a real iPhone.
Part 1 issues are written in full detail; Part 2 issues are shorter and
get their detail when we reach them.

| Milestone | Steps | Done when |
|---|---|---|
| **M0** Foundations | 001–007 | A "hello" page opens on both iPhones; the service survives a reboot; a backup restores; CI runs the tests |
| **M1** First shopping trip | 008–022 | Both of you scanned 20+ products in real shops, with offline saves, and nothing was lost |
| **M2** Risk tests (go/no-go) | 023–027 | The new MCP, Continente (3 days + rate limit) and Pingo Doce are tested and the plan adjusted |
| **M3** Product screen | 028–029 | Photo, details and your paid history on the product screen |
| **M4** Matching | 030–037 | 10 kitchen products matched with no multipack mistakes |
| **M5** Daily price tracker | 038–046 | A week of daily online prices with no gaps |
| **M6** Location | 047–050 | In a real Continente the store and price are filled in without typing |
| **M7** Comparisons | 051–055 | Stats, trend and graph correct on 8 months of test data; online vs shelf gap measured |
| **M8** Usual basket, email, banner | 056–062 | The weekly email arrives and the in-store banner works |
| **M9** Part 1 hardening | 063–066 | A real week of use by both of you, checklist signed off |
| **M10** Before going public | 067–076 | Legal check done; strangers can sign up with an email and an alias; matcher on the Claude API |
| **M11** Shared price pool | 077–084 | A typo like 8,90 € for 0,89 € is flagged; photos are deleted on schedule |
| **M12** Receipts | 085–088 | A real Continente receipt becomes its prices with at most one correction |
| **M13** What contributors get | 089–091 | A contributor sees what a non-contributor doesn't, and gets the basket emails |
| **M14** Near-shop alerts | 092–102 | Web push and the timed push work; native alerts if step 095 says yes |
| **M15** Public website | 103–107 | The Braga basket index compares 3+ chains on identical products |
| **M16** Community | 108–113 | Deals, forum, moderation, and the bot's weekly thread labelled as a bot |
| **M17** Points | 114–117 | Every point traces back to a verified price |
| **M18** The 500 € boost | 118–124 | A pro scanner outside the store can't get paid; the payout matches the ledger to the cent |

---

## 👥 Part 2: the Community (Braga first)

> Every price someone saves for themselves also goes into a shared pool.
> Contributors see everything the pool knows; the public sees enough to
> want in.

Part 2 moves the app from Tailscale to a **public site with accounts**
(email magic link, the same pattern as the portfolio tracker) at
`singleuseapps.com/precojusto`. The Tailscale address is retired after
the move. It launches in **one city, Braga**, because density matters
more than coverage: 500 prices in one city answer real questions, while
500 prices spread across the country are noise.

**Before anything is public:** a legal check on showing the chains'
online prices to other people (EU database rights and the chains'
terms), and on the Open Food Facts and OpenStreetMap licence (ODbL),
which requires credit and may require sharing a derived database.

```
 a person's scan / receipt ──► observation ──► shared pool ──► aggregates
   (EAN, price, store, day)    + alias, proof    checked,       median per chain,
                                + photo          flagged        city and week
                                                    │
                          ┌─────────────────────────┼──────────────────────────┐
                          ▼                         ▼                          ▼
                 🌍 public teaser          🔑 contributors             🏆 points ledger
                 Braga basket index        every price, history,      verified data only,
                 deals headlines           basket elsewhere, alerts,  drives rankings,
                                           full deals + forum         prizes and payouts
```

**Cold start:** the online prices from Part 1 (Continente, Pingo Doce)
make the pool useful before the community exists. **Receipt scanning**
becomes core: one photo yields ~30 prices in ten seconds, and it covers
the chains with no online price list (Lidl, Mercadona, Aldi).

### Who sees what

| | 🌍 Visitor | 👤 Member | 🔑 Contributor |
|---|---|---|---|
| Braga basket index chart and its monthly change | ✅ | ✅ | ✅ |
| Deals feed headlines | ✅ | ✅ | ✅ |
| Own purchases, history and spending | — | ✅ | ✅ |
| Price of every product per chain, with history | — | — | ✅ |
| "Your basket, priced elsewhere" | — | — | ✅ |
| Usual-basket emails and near-shop alerts | — | — | ✅ |
| Full deals, general forum, posting | — | — | ✅ |

A **visitor** isn't logged in. A **member** has an account. A
**contributor** has added a **verified** price in the last 30 days. The
pool is **closed**: no export to Open Prices for now.

### Features for the community launch

| Feature | What it does |
|---|---|
| 🧺 **Basket index chart** | One point per chain, drawn as a small basket icon at that chain's cost for the same basket in Braga, with the euro value beside it. **Tap** shows the contents and the change vs last month. At first the basket holds **national-brand products only** (identical EAN in every chain); own-brand equivalents come later. The public showcase |
| 💸 **"Your basket, priced elsewhere"** | "Your last 4 shops would have cost 11,40 € less at Pingo Doce" |
| 🔔 **Basket emails and alerts** | The Part 1 emails, banner and push, now with community prices |
| 🏷️ **Structured deals feed** | Each deal is tied to a product and a store, with an end date, votes and automatic expiry; comments underneath |
| 💬 **One general forum** | A single board for anything |
| 🤖 **Discussion bot** | Starts regular threads from the data: "olive oil +12% in Braga this month, where do you buy it?" **Always labelled as a bot** (EU AI Act disclosure). A few Claude API calls a week |
| 📈 **Impact stats** | "Your prices were viewed 1 240 times this month" |
| 🎯 **Missions** | "Nobody has checked olive oil at this store in 30 days": extra **points** (not money) |
| ⚖️ **Quality-weighted points** | The first price per product, store and week earns more; a receipt beats a typed price; only **verified** data counts |

**Verified** means one of: confirmed by a second person (same product
and store within 7 days), read from a receipt, or backed by a label
photo that shows the same price. A price flagged as an outlier against
the median is never verified.

### 💶 The 500 € boost (Braga only, with a fixed end date)

| Share | For | Rule |
|---|---|---|
| **300 €** | Paid gaps | **5 cents** per first verified price of a product × store. Paid monthly with a minimum payout (e.g. 5 €) so transfer fees stay small. 300 € ≈ 6 000 new prices. **Own-brand products earn nothing**; their prices are still kept |
| (same pot) | Professional scanners | A small invited group (3–5 people) at **8 cents**, with full checks: in-app camera only (no gallery), GPS inside the store's OpenStreetMap outline (allowing for indoor GPS error), photo timestamps against the GPS fix, the shelf-label photo read against the typed price, duplicate-photo detection, and spot checks against receipts |
| **150 €** | Top contributor of the month | A 25 € chain gift card, 6 months, ranked on verified points. A prize for merit, not a draw |
| **50 €** | Reserve | Transfer fees and disputed payouts |

Paying people counts as income on their side; how payouts are made (cash
or gift cards) is still open.

### Identity and privacy

- **Public alias:** one per account, tied to the login email. The email is never shown; deleting the account removes the alias everywhere.
- **Label photos** are kept to verify that the product was the right one, then **deleted 30 days after verification**, or **60 days after upload** if never verified. The rule is shown at upload.
- **Receipt photos** are **deleted right after they are read**. Only the store, date, product lines and prices are kept; NIF and card digits never are.
- Your **location stays on the phone**. Only prices, store and day go into the pool; who bought what is never shown to others.

### Data model additions

| Table | Columns | Notes |
|---|---|---|
| `users` (extended) | + `alias` · `last_contribution` | `alias` unique; `last_contribution` drives the contributor level |
| `stores` (extended) | `outline` filled | For the GPS check |
| `purchases` (extended) | + `proof` · `photo_path` · `photo_delete_after` · `status` | `proof` is `typed`, `label_photo`, `receipt` or `online`; `status` is `pending`, `verified` or `flagged` |
| `receipt_lines` | `chain` · `line_text` · `ean` · `confirmed_by` | Learned mapping from receipt text to product |
| `baskets` | `id` · `city` · `name` · `items` (EANs + quantities) | The fixed baskets behind the index chart |
| `deals` | `id` · `ean` · `store_id` · `price_cents` · `ends` · `user_id` · `votes` | Expire automatically |
| `posts` | `id` · `thread_id` · `user_id` · `is_bot` · `body` · `created_at` | Forum; `is_bot` drives the label |
| `push_subscriptions` | `user_id` · `endpoint` · `keys` | Web push |
| `points` | `id` · `user_id` · `purchase_id` · `reason` · `points` · `cents` | Ledger: every point and cent traceable to a price |
| `payouts` | `id` · `user_id` · `amount_cents` · `method` · `paid_at` | Monthly batch |

### 🏷️ Own-brand equivalents (later)

Own-brand products (Continente's own brand, Pingo Doce's, Lidl's
sub-brands such as Milbona) are sold only by their own chain, so they
never match across chains by barcode. Their prices are **kept in the
pool**, but they **earn no cents** during the boost. Comparing them
needs a human decision: is Continente's *pizza romana* the same product
as Pingo Doce's? Since Lidl, Aldi and Mercadona sell mostly own-brand,
this is what eventually makes the basket index fair to them.

```
 daily job                    LLM proposes                 owner decides
 new own-brand products ──►  "Continente pizza romana  ──►  ✅ approve ──► compared across
 since yesterday              ≈ Pingo Doce pizza romana"    ❌ reject       chains, usable in
                              + reasons, confidence                         basket index
                                                            (a rejection is remembered,
                                                             never proposed again)
```

- **Spotting own-brand:** a `brand_owners` list maps each brand to its chain (Continente → Continente, Milbona → Lidl, …), checked against the Open Food Facts brand.
- **The proposal:** the LLM compares category, name, pack size (same size or a stated €/kg basis), and where Open Food Facts has them, ingredients and Nutri-Score. Each proposal states its reasons and a confidence.
- **The request:** one daily email digest with a review page, one tap per pair. Nothing is compared until a human approves.
- **Data:** `equivalents` (`ean_a` · `ean_b` · `confidence` · `reasons` · `status` proposed / approved / rejected · `proposed_at` · `decided_by` · `decided_at`).

### Later in Part 2

| Idea | Note |
|---|---|
| **Smart shopper ranking per city** | How your prices compare with others for the same products. Public under the alias; needs density first |
| **Guardian of a store** | Whoever keeps a store's prices fresh |
| **Public monthly basket index** ("Braga basket +3,1%") | After 3+ months of data. Press angle |
| **Levels and badges** | Once quality-weighted points have run for a while |
| **Own-brand equivalents** | LLM proposes, a human approves (see above) |
| **More cities** | Only after Braga is dense |

Ruled out: prize draws (replaced by the merit prize), cashback or chain
partnerships (conflict of interest), streaks (annoying for weekly
shoppers).

---

## 🔭 Later

| Idea | What it needs |
|---|---|
| **Equivalent products** ("cheapest 1 L semi-skimmed milk") | Parse pack sizes into €/kg and €/L, group by Open Food Facts category |
| **Open Prices** (Open Food Facts' open price database) | The pool is closed for now; could be reconsidered for the public part only |
| **More chains** (Auchan, maybe Intermarché) | Auchan runs on the same shop platform; Intermarché reportedly blocks scrapers |
| **UPC-E barcodes** | Rare in Portugal; add if they show up |

---

## ⚠️ Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Shops block the server's daily requests (Cesta was already locked out of Continente) | No free daily prices | Tested before building the tracker; polite pacing and a daily cap; fall back to the MCP, or run the tracker from a home connection |
| The price MCP changes or goes offline | No new matches | The matcher doesn't depend on one MCP; matches are stored by URL/pid, so daily tracking keeps going |
| Headless Claude's MCP sign-in expires | Matcher fails quietly | Logged; the health page shows "pending for > 1 day"; failed jobs send an email |
| Wrong match (size or multipack) | Misleading prices | EAN check on Continente, strict size rule, a checking script, "Produto errado?" |
| Online price ≠ shelf price (card discounts, local prices) | Prefilled price and emails are wrong | Measured in step 055; always labelled "online price" and editable. Paid prices are the truth |
| Open Food Facts doesn't know Portuguese own-brand products | No name on first scan | Ask once; optionally contribute the product to Open Food Facts |
| No signal in the shop | Lost prices | Offline queue on the phone, sent later exactly once |
| Losing the real shopping data | History gone | Nightly backup with a tested restore, from the first step |
| Shops' terms of use | Legal grey area | Low request volume; a legal check before Part 2 shows online prices to other people; community shelf prices are safer to publish |
| Apple rejects the native app as "just a website", or people refuse "Always" location | No near-shop alerts | The email, banner and timed push work without it; the native app gets real native value (geofences) |
| Too few contributors in Braga | Empty aggregates, nobody stays | Personal value first, online prices as the floor, the 500 € boost aimed at gaps |
| Fake prices for points or cents | Polluted pool, wasted budget | Only verified prices earn; outlier flags; pro-scanner checks; top earners checked by hand before paying |
| Shoppers' privacy (receipts, locations, habits) | GDPR exposure | Alias only, location kept on the phone, receipts deleted after reading, label photos deleted on schedule, no per-person data shown |
| Claude costs once strangers add products | Spending runs away | Claude API with a monthly cap before Part 2 opens |
| Staff ask scanners to stop photographing shelves | Pro scanning stalls | Scanners behave as shoppers; receipts as the fallback proof |
| Forum spam or chains posting fake deals | Lost trust | Contributors-only posting, votes, expiry, moderation |

---

## ❓ Open Questions

1. **The new price MCP:** which one replaces Cesta (blocks step 023).
2. **Email sender:** the address and domain to use with Resend (blocks step 058).
3. **Payouts:** cash or chain gift cards for the boost, and how to handle them for tax (blocks step 124).
4. **Native app:** pay for the Apple developer account, and publish as an individual (your real name is shown as the seller) or as a company? Decided in step 095.
