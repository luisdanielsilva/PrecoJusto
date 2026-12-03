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

It's built in two parts. **Part 1 is a personal app**, useful to one
person on day one. **Part 2 opens it to a community, starting in
Braga:** every price someone saves for themselves also lands in a shared
pool, and the pool shows where a basket is cheapest, chain by chain and
month by month. Nobody is asked to do data entry for strangers; the
shared data is a side effect of people tracking their own shopping.

---

## 🎯 What a Scan Shows

- 🏷️ the **current online price** at the chain you're in, filled in automatically
- 🧾 what **you paid** before: last, lowest and average
- 📈 how the price **has changed**, e.g. "▲ 21% vs 6 months ago"
- 📊 a **graph** of the price at each chain over time

When you buy it, you confirm the price (or correct it) and it's saved as a
**paid** price, kept separate from the prices read online.

---

## ⚙️ How It Works

```
iPhone (Safari PWA)                         VPS
┌─────────────────────┐   Tailscale HTTPS   ┌──────────────────────────────────────┐
│ camera → barcode    │ ──────────────────▶ │ App server (API + static files)      │
│ GPS → nearest store │                     │   └─ SQLite database                 │
│ price box + graph   │ ◀────────────────── │                                      │
└─────────────────────┘                     │ Matcher (Claude Code + Cesta MCP)    │
        │                                   │   started when a new product appears │
        └─▶ OpenStreetMap (store lookup)    │                                      │
                                            │ Daily tracker (cron, plain HTTP)     │
                                            │   reads online prices once a day     │
                                            └──────────────────────────────────────┘
                                                 │            │            │
                                         Open Food Facts   Cesta MCP   Continente /
                                                                       Pingo Doce sites
```

**Four parts:**

1. **App server**: serves the web app and a small JSON API, and owns the database.
2. **Matcher**: a headless Claude Code run (`claude -p`) with only the Cesta tools and `curl` allowed. It reads the "to match" list from the API and writes the matches back.
3. **Daily tracker**: a cron job that fetches each matched product page and records the price.
4. **Web app**: scanner, product screen, price entry, history and graph.

---

## 🧭 Decisions So Far

| Topic | Decision | Why |
|---|---|---|
| 📱 Phone app | **Web app (PWA)** in Safari, added to the home screen | No Xcode, no €99/year Apple account, works today. Native iOS stays an option for later |
| 🔐 Access | **Tailscale** (`tailscale serve`) with HTTPS on a `.ts.net` address | Safari needs HTTPS for the camera and GPS. Only your own devices can reach it |
| 🖥️ Backend | **VPS** (Ubuntu, no Docker, existing backups) | Already runs Claude Code, one project per folder |
| 📷 Barcode scanning | Phone camera via a JavaScript scanning library | Works in Safari on iOS |
| 🥫 Product details | **Open Food Facts** API: name, brand, pack size, photo, category, Nutri-Score | Free, and keyed by barcode |
| 🔗 Barcode → chain product | **Claude Code + Cesta MCP**, once per new product | Continente lists the product's EAN, so matches are exact and the multipack trap is caught |
| 📅 Daily price history | **Plain script** (no AI) reading each matched product page once a day | Free and light. Cesta is the fallback if a page keeps failing |
| 📍 Store detection | **GPS + OpenStreetMap** (Overpass API): nearest supermarket within ~200 m | Sets the store and chain automatically |
| 🏪 Chains (v1) | **Continente, Pingo Doce** (the ones Cesta covers) | Auchan could follow. Lidl, Aldi and Mercadona publish no full online price list, so for those only paid prices are shown |
| 🗣️ App language | **Portuguese (pt-PT)**: all screens, buttons and messages; dates as dd/mm/aa, prices as 1,05 € | Product names from the chains and Open Food Facts are already in Portuguese |
| 👤 Users | **One person** in Part 1 | The community comes in Part 2 |

---

## 🚶 User Flows

### Scan in the shop (the main flow)

1. Open the app → tap **Scan** → point the camera at the barcode.
2. The app asks for the location (once), finds the supermarket you're in and fills in the **Store**.
3. The product screen shows the photo, name, brand and size (from Open Food Facts), the **online price at each chain** with a trend vs ~6 months ago, and a **price box prefilled** with the online price of the chain you're in.
4. Compare it with the shelf. Same price → tap **Save price**. Different → type the shelf price → **Save price**.
5. It's saved as a **paid** price, with chain, store and date.

### First time a product is scanned

1. The product is created and its details are fetched from Open Food Facts.
2. If Open Food Facts doesn't know it, the app asks for the name once.
3. The matcher starts in the background; the screen shows "searching…" for each chain.
4. About a minute later the online prices appear, and the screen refreshes itself.

### Wrong match

- Each chain shows the product it matched. **"Wrong product?"** deletes that match and its online prices.
- Later: **"Search again"** with a hint, e.g. "it's the 1 L carton, not the pack".

### At home

- Browse recent purchases and tracked products, and open any of them for history and the graph.

---

## 🗄️ Data Model (SQLite)

| Table | Columns | Notes |
|---|---|---|
| `products` | `ean` (PK) · `name` · `brand` · `quantity` · `category` · `image_url` · `nutriscore` · `off_found` · `created` | One row per barcode |
| `chain_links` | `ean` · `chain` · `pid` · `url` · `name` · `size` · `status` · `note` · `fail_count` · `last_error` · `last_check` · `updated` | Which product at each chain matches the barcode. `status` is `pending`, `matched` or `not_found`; `note` says how the match was found, e.g. "EAN match" |
| `prices` | `id` · `ean` · `chain` · `store` · `price` · `source` · `day` · `promo` | Every price ever seen. `source` is `online` or `paid` |

- At most **one online price per product, chain and day**; re-running overwrites it.
- **Paid prices are never overwritten**, and can be deleted by hand.
- Later: `price_per_unit` (€/kg, €/L) once pack sizes are parsed.

---

## 🔌 API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/product/{ean}` | Product + matches + online prices + paid stats + full price history. Creates the product on first scan and starts the matcher |
| POST | `/api/purchase` | Save a paid price `{ean, price, store, day}` |
| POST | `/api/rename` | Set the name of an unknown product (re-triggers matching) |
| POST | `/api/link` | Set or clear a chain match (used by the matcher and the "Wrong product?" button) |
| GET | `/api/pending` | Work list for the matcher: new matches + links that keep failing |
| GET | `/api/recent` | Recent purchases, known stores, number of tracked products |
| DELETE | `/api/price/{id}` | Delete a paid price |

The server listens on `127.0.0.1` only, so Tailscale is the only way in. No
login is needed while there is a single user.

---

## 🔎 Matching and Price Collection

### Matcher (Claude Code + Cesta)

- **Trigger:** a new product is scanned, a product is renamed, or the tracker reports failures. Also an hourly cron as a safety net, which exits without starting Claude when there's nothing to do.
- **Search:** by brand + name + size, checking the top 1–3 results with `get_product`.
- **Continente:** accept only if a listed EAN equals ours.
- **Pingo Doce** (lists no EAN): same brand, same variant **and** same pack size.
- **Never match a multipack to a single unit.** When in doubt → `not_found`.
- Record today's price when matching.
- **Safety:** allowed tools are limited to `mcp__cesta` and `curl`, max turns are capped, and a lock file ensures only one run at a time.
- **Cost:** a few Cesta calls per new product. The daily checks don't use Claude unless they fail.

### Daily tracker (no AI)

- Runs from cron once a day (e.g. 07:15).
- For each matched link: one plain HTTP request, a 4–12 s pause between requests, normal browser headers.
- Reads the price in this order: the shop's embedded product data (`data-product-tile-impression` on Continente, `data-gtm-info` on Pingo Doce), then standard JSON-LD, then meta tags.
- Detects promotions (a struck-through old price).
- Counts failures per link. After **2 failures in a row** the product goes back to the matcher, which reads the price through Cesta.
- A `--test <url>` mode checks one page by hand.

### Why this split

- Cesta is the most reliable way to find the **right** product, and that is the hard part.
- The daily reading is simple and repetitive, so a free script does it.
- If the shops block the server, everything keeps working through Cesta, just with more Claude usage.

---

## 🚧 Build Plan, Part 1: the Personal App

Each phase ends with something usable on the phone. **About 6–7 evenings**
for a solid personal version.

1. **Phase 0, infrastructure (½ evening):** project folder and git repo; Tailscale with MagicDNS + HTTPS certificates and `tailscale serve --bg <port>`; `claude mcp add --transport http --scope user cesta <URL>`, then authenticate via `/mcp`.
2. **Phase 1, scan + paid price history (1 evening):** scanner, manual barcode entry, product screen, save paid price, history list, recent purchases; the store field remembers the last store.
3. **Phase 2, Open Food Facts details (½ evening):** name, brand, size, photo, category and Nutri-Score on first scan; ask for the name when it's unknown.
4. **Phase 3, matching with Cesta (1 evening):** `chain_links`, `/api/pending`, `/api/link`, matcher script + prompt, background start, the "searching…" state, "Wrong product?".
5. **Phase 4, daily tracker (1 evening):** tracker script, cron, failure counter, fallback to the matcher, logs. **First test:** `tracker.py --test` on one Continente and one Pingo Doce URL from the server. It decides whether the free path works.
6. **Phase 5, GPS + prefilled price (½ evening):** location → OpenStreetMap → store; prefill the price box with that chain's online price, with a note ("Continente online price today").
7. **Phase 6, comparisons + graph (1 evening):** "vs last time", "vs ~6 months ago", "lowest you've paid"; a stepped line per chain (online) plus dots for paid prices.
8. **Phase 7, hardening (½ evening):** systemd service, cron, log rotation, backups that include the database, and a health page showing products tracked, the last tracker run and failing links.

---

## ✅ Definition of Done, Part 1

| Phase | Done when |
|---|---|
| 0 | A "hello" page opens on the iPhone over `https://…ts.net`, and `claude -p "search Cesta for leite mimosa"` works on the server |
| 1 | A real product is scanned in a shop, its price saved, and it's there on the next scan |
| 2 | 10 products from the kitchen show correct details (expect some unknowns) |
| 3 | Those 10 products are matched with **no multipack mistakes**, and every match note says how it was found |
| 4 | A week of daily prices is in the database with no gaps |
| 5 | In a real Continente the store and price are filled in without typing |
| 6 | The graph and comparisons are correct on test data covering 8 months |
| 7 | It survives a server reboot, and one glance shows whether yesterday's check ran |

---

## 👥 Part 2: the Community (Braga first)

> Every price someone saves for themselves also goes into a shared pool.
> Contributors see everything the pool knows; the public sees enough to
> want in.

Part 2 moves the app from Tailscale-only to a **public site with
accounts** (email magic link, the same pattern as the portfolio tracker).
It launches in **one city, Braga**, because density matters more than
coverage: 500 prices in one city answer real questions, while 500 prices
spread across the country are noise.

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

| | 🌍 Public | 🔑 Contributor |
|---|---|---|
| Braga basket index chart and its monthly change | ✅ | ✅ |
| Deals feed headlines | ✅ | ✅ |
| Price of every product per chain, with history | — | ✅ |
| "Your basket, priced elsewhere" | — | ✅ |
| Price-drop alerts | — | ✅ |
| Full deals, general forum, posting | — | ✅ |
| Own history and spending | ✅ (your own) | ✅ |

A **contributor** is anyone who added a price in the last 30 days. The pool is **closed**: no export to Open Prices for now.

### Features for the community launch

| Feature | What it does |
|---|---|
| 🧺 **Basket index chart** | One point per chain, drawn as a small basket icon at that chain's cost for the same basket in Braga, with the euro value beside it. Hover shows the contents and the change vs last month. Baskets hold **identical products** in every chain (EAN match, or own-brand equivalents a human has approved; see below). The public showcase |
| 💸 **"Your basket, priced elsewhere"** | "Your last 4 shops would have cost 11,40 € less at Pingo Doce" |
| 🔔 **Price-drop alerts** | On products you buy |
| 🏷️ **Structured deals feed** | Each deal is tied to a product and a store, with an end date, votes and automatic expiry; comments underneath |
| 💬 **One general forum** | A single board for anything |
| 🤖 **Discussion bot** | Starts regular threads from the data: "olive oil +12% in Braga this month, where do you buy it?" **Always labelled as a bot** (EU AI Act disclosure). A few Claude API calls a week |
| 📈 **Impact stats** | "Your prices were viewed 1 240 times this month" |
| 🎯 **Missions** | "Nobody has checked olive oil at this store in 30 days": extra points, and paid during the boost |
| ⚖️ **Quality-weighted points** | The first price per product, store and week earns more; a receipt beats a typed price; only **verified** data counts (confirmed by a second person or a receipt, and not flagged as an outlier against the median) |

### 💶 The 500 € boost (Braga only, with a fixed end date)

| Share | For | Rule |
|---|---|---|
| **300 €** | Paid gaps | **5 cents** per first verified price of a product × store. Paid monthly with a minimum payout (e.g. 5 €) so transfer fees stay small. 300 € ≈ 6 000 new prices. **Own-brand products earn nothing**; their prices are still kept |
| (same pot) | Professional scanners | A small invited group (3–5 people) at **8 cents**, with full checks: in-app camera only (no gallery), GPS inside the store's OpenStreetMap outline, photo timestamps against the GPS fix, the shelf-label photo read against the typed price, duplicate-photo detection, and spot checks against receipts |
| **150 €** | Top contributor of the month | A 25 € chain gift card, 6 months, ranked on verified points. A prize for merit, not a draw |
| **50 €** | Reserve | Transfer fees and disputed payouts |

Paying people counts as income on their side; how payouts are made (cash
or gift cards) is still open.

### Identity and privacy

- **Public alias:** one per account, tied to the login email. The email is never shown; deleting the account removes the alias everywhere.
- **Photos** (receipts, products, store) are kept to verify that the product was the right one, then **deleted 30 days after verification**. The rule is shown at upload.
- Only prices, store and day go into the pool; who bought what is never shown to others.

### Data model additions

| Table | Columns | Notes |
|---|---|---|
| `users` | `id` · `email` · `alias` · `created` · `last_contribution` | `alias` unique; `last_contribution` drives the 30-day access rule |
| `stores` | `osm_id` (PK) · `chain` · `city` · `lat` · `lon` · `outline` | From OpenStreetMap; `outline` for the GPS check |
| `prices` (extended) | + `user_id` · `osm_id` · `proof` · `photo_path` · `photo_delete_after` · `status` | `proof` is `typed`, `label_photo`, `receipt` or `online`; `status` is `pending`, `verified` or `flagged` |
| `baskets` | `id` · `city` · `name` · `items` (EANs + quantities) | The fixed baskets behind the index chart |
| `deals` | `id` · `ean` · `osm_id` · `price` · `ends` · `user_id` · `votes` | Expire automatically |
| `posts` | `id` · `thread_id` · `user_id` · `is_bot` · `body` · `created` | Forum; `is_bot` drives the label |
| `points` | `id` · `user_id` · `price_id` · `reason` · `points` · `cents` | Ledger: every point and cent traceable to a price |
| `payouts` | `id` · `user_id` · `amount` · `method` · `paid_at` | Monthly batch |

### Build plan, Part 2

1. **Phase 8, accounts and the public site:** magic-link login, aliases, the move from Tailscale to a public HTTPS site.
2. **Phase 9, the shared pool:** observations with proof, Braga stores from OpenStreetMap, outlier flags, verification rules, photo deletion job.
3. **Phase 10, receipt scanning:** photo → lines → products, with the user confirming the matches.
4. **Phase 11, what contributors see:** per-product prices per chain, "basket elsewhere", alerts, the 30-day access rule.
5. **Phase 12, basket index chart:** basket definitions, the chart, the public teaser page.
6. **Phase 13, deals feed, forum and bot.**
7. **Phase 14, points and missions:** the ledger, quality weights, impact stats.
8. **Phase 15, the boost:** professional-scanner checks, monthly payouts, the top-contributor prize, a public end date.

| Phase | Done when |
|---|---|
| 8 | A stranger can sign up with an email and pick an alias; the old Tailscale address still works |
| 9 | A typo like 8,90 € for a 0,89 € product is flagged, and photos disappear 30 days after verification |
| 10 | A real Continente receipt becomes its prices with at most one correction |
| 11 | A contributor sees prices a non-contributor doesn't, and loses access after 30 quiet days |
| 12 | The Braga basket index compares at least 3 chains on identical products |
| 13 | The bot's weekly thread appears, labelled as a bot |
| 14 | Every point traces back to a verified price |
| 15 | A pro scanner standing outside the store cannot get paid; the first monthly payout matches the ledger to the cent |

### 🏷️ Own-brand equivalents (later)

Own-brand products (Continente's own brand, Pingo Doce's, Lidl's
sub-brands such as Milbona) are sold only by their own chain, so they
never match across chains by barcode. Their prices are **kept in the
pool**, but they **earn no cents** during the boost. Comparing them
needs a human decision: is Continente's *pizza romana* the same product
as Pingo Doce's?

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
- **The request:** one daily email digest with a review page, one click per pair. Nothing is compared until a human approves.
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
| **Native iOS app** | Only if the web app falls short (faster scanning, offline use). Needs Xcode on a Mac, and $99/year to keep it installed |

---

## ⚠️ Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Shops block the server's daily requests | No free daily prices | Fall back to Cesta (uses Claude allowance), or run the tracker from a machine on a home connection |
| Cesta changes or goes offline | No new matches | Matches are stored by URL/pid, so daily tracking keeps going; matching waits |
| Headless Claude Code's MCP sign-in expires | Matcher fails quietly | Log to `matcher.log`; the health page shows "pending for > 1 day" |
| Wrong match (size or multipack) | Misleading prices | EAN check on Continente, strict size rule, "Wrong product?" button |
| Online price ≠ shelf price (card discounts, local prices) | Prefilled price is wrong | Always labelled "online price" and editable. Paid prices are stored separately and are the truth |
| Open Food Facts doesn't know Portuguese private-label products | No name on first scan | Ask once; optionally contribute the product to Open Food Facts |
| Overpass (OpenStreetMap) slow or down | Store not detected | Fall back to the last used store; cache known stores locally |
| Shops' terms of use | Legal grey area | Low request volume. Before Part 2 shows online prices to other people, a legal check (EU database rights); community shelf prices are safer to publish |
| Too few contributors in Braga | Empty aggregates, nobody stays | Personal value first, online prices as the floor, the 500 € boost aimed at gaps |
| Fake prices for points or cents | Polluted pool, wasted budget | Only verified prices earn; outlier flags; pro-scanner checks; spot checks against receipts |
| Shoppers' privacy (receipts, locations, habits) | GDPR exposure | Alias only, photos deleted 30 days after verification, no per-person data shown |
| Staff ask scanners to stop photographing shelves | Pro scanning stalls | Scanners behave as shoppers; receipts as the fallback proof |
| Forum spam or chains posting fake deals | Lost trust | Contributors-only posting, votes, expiry, moderation |

---

## ❓ Open Questions

1. **Tech stack:** dependency-free (Python standard library + SQLite) or a framework (FastAPI / Node)? Dependency-free is simpler for Part 1; since Part 2 makes it a public site with accounts, a framework is the safer start.
2. **Who builds it:** Claude Code on the server, phase by phase with this plan as the brief, or OpenCode?
3. **Cesta MCP address:** Phase 3 depends on it.
4. **Which chains matter most?** If most shopping happens at Lidl or Mercadona, the online-price part adds less, and receipt scanning (Part 2) should move earlier.
5. **Other people in the household?** If yes, add a per-user name to paid prices from the start. It's cheap now and painful to add later.
6. **Payouts:** cash or chain gift cards for the boost, and how to handle them for tax. To settle before Phase 15.
