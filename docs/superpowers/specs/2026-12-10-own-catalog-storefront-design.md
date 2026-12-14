# Own Card Catalog + Fast Storefront — Design

Date: 2026-12-10
Status: Draft for approval
Supersedes (in part): `2026-05-14-mtg-customer-catalog-dashboard-design.md` — the storefront's data source, filtering and paging. Cart, checkout flow and admin console are unchanged.

## Intent and why

The customer storefront should feel as fast as competitor Green Gate Hobbies (shop.greengatehobbies.com) and McMaster-Carr when browsing, filtering and paging through a large card catalog.

Today the storefront is slow and its filters are misleading:

- Every page change calls **Scryfall's public search API from the browser** (`scryfallCatalog.ts`) *and* re-downloads the **entire inventory** from `GET /api/catalog` (no paging, sold-out lots included), then merges the two in the browser (`inventoryAvailability.ts`).
- Color, rarity, price, condition and set filters run in the browser (`filterCatalog` in `catalog.ts`) over only the ~175 cards Scryfall returned for that page, so they don't filter the real catalog.
- Filters/page aren't in the URL; images are full Scryfall `normal` size with no `srcset`.

What the competitors do (measured 2026-12-10):

- **Green Gate:** own backend endpoint (`/api/storefront/products/list`) does filtering, sorting, counting and paging in the database; returns only the 60 cards on the page (~40–55 KB JSON, ~320 ms at any page depth over 41k products). Filter options (sets etc.) come from one cached meta call. Lazy, `srcset`-sized images. Filters/page live in the URL. Page count capped at 200.
- **McMaster-Carr:** page shell loads once; each click fetches and swaps only the content container (URL updated with `pushState`). Hovering a link **prefetches** that container. Container responses are `Cache-Control: public, max-age=31536000, immutable`, made safe by a **version segment in every URL** (`/mv<version>/...`), and served via a CDN (Akamai), so most clicks resolve in <100 ms. Fixed-size thumbnails, preloaded fonts, analytics never blocks rendering.

## Goals

1. Store our own catalog of **English paper printings** (not just what we stock) so the storefront never calls Scryfall at browse time.
2. All filtering, sorting, counting and paging happens in Postgres via one indexed query per request; the browser receives only one page (60 cards) of slim data.
3. Customer page uses the Green-Gate-style **left filter sidebar** layout (option A, chosen), consistent and tidy.
4. Most clicks feel instant: CDN-cached versioned responses, client-side result cache, next-page and hover prefetch, only the results area re-renders.

## Non-goals

- Languages other than English in the catalog (Japanese etc. later; importer built so adding a language is a filter change). Non-English **inventory** still shows (see "Inventory not in catalog").
- Any action on out-of-stock cards (no notify-me, no requests) — they are **browse only**.
- Typo-tolerant search, per-option filter counts (facet counts), an external search service.
- Changes to admin flows (add card, pricing, sales) beyond the one hook in "Inventory not in catalog".

## Anti-goals (failure even if it "works")

- Storefront showing stock or a price that's no longer true after a sale/edit (stale cache).
- An out-of-stock card being addable to cart, or showing a price.
- Breaking existing admin inventory, pricing or sales behaviour.
- A Scryfall outage breaking the storefront.

## Constraints

- Stack: Express API as a Vercel function (region `sin1`), Postgres on Supabase (direct `pg` pool via `DATABASE_URL`), React 19 + Vite SPA, pnpm monorepo, tests on PGlite (`apps/api/src/tests/testDatabase.ts` runs `schema.sql`).
- `schema.sql` is idempotent and is re-run as the migration; new DDL must use `IF NOT EXISTS`.
- RLS is enabled with no policies on every table (only the API touches the DB); new tables follow suit.
- Scryfall bulk `default_cards` is ~500 MB JSON — too big for a Vercel function run; must be streamed, never `JSON.parse`d whole.
- Supabase storage: ~90k slim rows + indexes should be ~150 MB or less.

## Approaches considered

- **A. Separate `catalog_cards` table, joined with `inventory_lots` per query — CHOSEN.** One SQL query per request: catalog filters plus stock aggregated from `inventory_lots` by `scryfall_id`. Inventory is small (hundreds–low thousands of lots), so the aggregation is cheap; with "In stock" checked the query is driven from inventory and touches only those rows. Nothing to keep in sync; stock changes are visible immediately. Can grow into B later without storefront changes.
- **B. Pre-combined `storefront_cards` table** with stock summaries baked in, rebuilt on import and updated on every inventory write. Fastest reads, but every write path must update it or the storefront lies. No visible gain at our size.
- **C. External search service (Meilisearch/Algolia/Typesense).** Typo tolerance and facet counts out of the box, but another service, cost, and a sync job. Postgres with indexes is fast enough for ~90k rows.

## Design (decided)

### 1. Catalog data

New table `catalog_cards`, one row per English paper printing:

| column | notes |
|---|---|
| `scryfall_id TEXT PRIMARY KEY` | join key to `inventory_lots.scryfall_id` |
| `oracle_id TEXT` | groups printings of the same card |
| `name TEXT`, `name_search TEXT` | `name_search` = lower-cased, accents stripped |
| `set_code`, `set_name`, `set_type`, `collector_number TEXT` | |
| `collector_number_sort INTEGER` | numeric prefix of collector number, for set ordering |
| `lang TEXT` | always `en` now; kept for future languages |
| `rarity TEXT` | common/uncommon/rare/mythic/special/bonus |
| `colors TEXT[]`, `color_identity TEXT[]` | |
| `mana_value DOUBLE PRECISION` | Scryfall `cmc` |
| `type_line TEXT`, `primary_types TEXT[]` | `primary_types` e.g. `{Creature,Artifact}` parsed from type line (front face for DFCs) |
| `finishes TEXT[]` | nonfoil/foil/etched |
| `legal_formats TEXT[]` | formats where status is `legal` or `restricted` |
| `image_small`, `image_normal`, `image_large TEXT` | from `image_uris` or `card_faces[0].image_uris` |
| `released_at DATE` | |
| `source TEXT` | `scryfall_bulk` or `inventory` (see below) |
| `updated_at TEXT` | |

Indexes:
- `pg_trgm` GIN on `name_search` (partial-name search with `ILIKE '%term%'`); `CREATE EXTENSION IF NOT EXISTS pg_trgm`.
- B-tree on `set_code`, `rarity`, `released_at DESC`, `(set_code, collector_number_sort)`, `oracle_id`.
- GIN on `color_identity`, `legal_formats`, `primary_types`, `finishes`.
- On `inventory_lots`: partial index `(scryfall_id) WHERE qty > 0 AND NOT is_sold_out`.

**Filter rule for the import** (English paper only, no tokens/digital):
keep when `lang = 'en'` AND `digital = false` AND `games` contains `paper` AND `layout` not in (`token`, `double_faced_token`, `emblem`, `art_series`) AND `set_type` not in (`token`, `memorabilia`). Language list is one constant so adding `ja` later is a one-line change.

### 2. Importer

- `apps/api/scripts/import-catalog.ts`, run as `pnpm --filter @mtg-inventory/api catalog:import` from the owner's machine with `DATABASE_URL` set.
- Reads `https://api.scryfall.com/bulk-data`, picks `default_cards`, streams the download and parses it incrementally (streaming JSON parser, e.g. `stream-json`), applies the filter rule, maps to rows, upserts in batches (~1,000 rows, `INSERT ... ON CONFLICT (scryfall_id) DO UPDATE`).
- Never deletes rows; never touches `inventory_lots`. Prints a summary (kept / skipped / upserted).
- At the end bumps the catalog version (section 4).
- Cadence: weekly or on new set release (manual). Can later move to a scheduled GitHub Action; out of scope now.
- Sends a descriptive `User-Agent` and `Accept` header per Scryfall's API rules.

### 3. Inventory not in catalog, and lot language

**How lots reference printings today:** the add-card flow (`AddCardPanel.tsx` → `ScryfallClient.searchPrints`, no `lang`) saves the **English printing's** `scryfall_id`; the lot's language lives separately in `inventory_lots.language`. So a Japanese lot shares the English printing's catalog row. Consequences (decided — builder's-reviewer finding, my call):

- Lot options are **kept apart by language**: the per-card stock aggregate groups by (condition, finish, language). Detail options, the "N options" count and cart lines carry `language`.
- Non-English options show a language badge (e.g. "JP") on the detail page option list and in the cart; the tile shows a small "also in JP" style hint only when the card has non-English stock. The tile image stays the English image.
- No language filter in this release (English-only catalog); add when the catalog gains languages.

**Rows missing from the catalog** (a brand-new card not yet in the last import, or any id the import skipped):

- On lot create, the API does `INSERT ... ON CONFLICT (scryfall_id) DO NOTHING` into `catalog_cards` with `source = 'inventory'`, using only fields already in the create payload (name, set, number, rarity, color identity, images). It **never overwrites** an existing (bulk) row and makes **no Scryfall call**, so admin add-card keeps working when Scryfall is down. Such partial rows lack type/format/mana value until the next import fills them (`ON CONFLICT DO UPDATE` from bulk data sets `source = 'scryfall_bulk'`). Accepted: only affects cards newer than the last import.
- The importer ends with a backfill pass: for any in-stock `inventory_lots.scryfall_id` still missing or still `source = 'inventory'` after the bulk pass, fetch it from Scryfall's card API (~10 req/s) and upsert the full row.
- The storefront query therefore only ever reads from `catalog_cards` joined to stock.

### 4. Catalog API

All public (mounted before `requireAdmin`), in a rewritten `catalogRoutes.ts` backed by a new `CatalogRepository` / `CatalogService`.

**Version stamp.** A `catalog_version` row in `settings` (integer stored as text). Bumped by **every write that can change stock, price or catalog rows**: the importer; lot create/update/delete; a sale; the price refresh cron and the manual price refresh (`priceRoutes`); apply-multiplier; TCGplayer re-linking; settings changes that affect selling price (multiplier, condition percentages). Bump = `UPDATE settings SET value = (value::int + 1)::text WHERE key = 'catalog_version'`. Centralised as one Express middleware mounted on the admin and cron routers: for any non-GET request that finishes with status < 400, it bumps the version **before the response is sent** (Vercel may freeze the function once the response ends, so a post-response bump could be lost). This covers every current and future write route; harmless writes (e.g. theme) also bump, which only costs a cache miss. The importer bumps on its own. One test per write path.

**`GET /api/catalog/meta`** → `{ version, sets: [{code,name,releasedAt,iconSvgUri?}], types: [...], formats: [...], rarities: [...], priceBands: [...] }`
`Cache-Control: public, s-maxage=5, stale-while-revalidate=25`. The client reads `version` from here.

**`GET /api/catalog?v=<version>&q=&colors=&colorMode=&rarity=&finish=&condition=&format=&set=&type=&minPrice=&maxPrice=&inStock=1&sort=&page=&pageSize=60`**
- One SQL query: filters on `catalog_cards`, `LEFT JOIN` an aggregate of in-stock lots per `scryfall_id` (total qty, min/max selling price, distinct conditions, distinct finishes, latest `created_at`), plus `count(*) OVER ()` or a separate count query for the total.
- `inStock=1` (default) turns the join into an inner join driven from in-stock lots.
- Price filters and price sorting apply to in-stock cards only; out-of-stock cards sort after in-stock ones under price sort.
- `condition` and `finish` filters match against in-stock lots (condition only makes sense for stock; finish matches stock when `inStock=1`, catalog `finishes` otherwise).
- **Lot-level filters narrow the lots first, then the card summary is built from matching lots only** (my call). With `condition=NM`, a card with an NM lot at ₱300 and an HP lot at ₱80 shows "₱300 · 1 option", not "from ₱80". A card matches `minPrice/maxPrice` if any in-stock lot is in range, and its shown price and price-sort key come from the cheapest matching lot. So tiles never contradict the active filters. The detail page still lists all in-stock options.
- Selling price = same rule as today: `suggested_price_php ?? buy_price_php_per_copy`.
- Validate all params with zod; `pageSize` default 35 (7 columns × 5 rows, changed 2026-12-14), max 60; `page` capped at 343 (~12,000 cards) (response includes `totalPages` capped, and `total` uncapped so the UI can say "showing first 12,000 — narrow your filters").
- Response: `{ items: CatalogCardSummary[], total, page, pageSize, totalPages, version }`. Summary carries only what a tile needs: scryfallId, name, setCode, setName, collectorNumber, rarity, imageSmall, imageNormal, inStock qty, fromPricePhp, optionCount, conditions, finishes.
- `Cache-Control: public, s-maxage=31536000, immutable` **when `v` matches the current version**; if `v` is missing or stale, respond with `Cache-Control: no-store` (or redirect to the current `v`) so a stale version is never cached under the new key.

**`GET /api/catalog/cards/:scryfallId?v=`** → card detail: full catalog row + every in-stock lot option (lot id, condition, finish, qty, price) + other in-stock printings with the same `oracle_id`. Same cache rule.

`GET /api/catalog` old shape (all lots) is removed; nothing else uses it besides the storefront.

### 5. Customer page (layout A)

- **Shell stays mounted**: header, search bar, sidebar. Only the results area re-renders on filter/sort/page changes.
- **Top bar:** search box (300 ms debounce), "In stock" checkbox (default on), sort menu, grid/list toggle.
- **Left sidebar filters:** color pips (W U B R G) on color identity with a mode dropdown beside them — **Includes** (default; card has at least the selected colors, `color_identity @> selected`), **At most** (Commander-style subset, `color_identity <@ selected`, colorless cards included), **Exactly** (identity equals the selection). API: `colors=U,B&colorMode=includes|atmost|exactly`. **Colorless** (empty identity) and **Multicolor** (2+ colors) are separate toggles that combine with the pips by AND (decided by owner, 2026-12-10); price bands in ₱ (under 50 / 50–200 / 200–1k / 1k+, plus custom min/max); rarity; finish; condition; format (Commander, Modern, Standard, Pioneer, Legacy, Vintage, Pauper); set (searchable dropdown from meta); type (from meta). Price and condition filters always apply to in-stock cards only; a small hint under them says so when "In stock" is off.
- **On phones** the sidebar becomes a "Filters" drawer.
- **Sort:** newest stock first (default; out-of-stock fallback `released_at DESC`), name A–Z/Z–A, price low/high, mana value, release date.
- **Results:** "1–60 of N", "Reset filters", numbered pager.
- **URL state:** every filter, sort and page lives in the query string (`/customer?q=sol&colors=W&page=2`), pushed with `history.pushState`; back/forward and refresh restore it.
- **Tiles:** in-stock → image, name, set + number, condition/finish (or "N options"), price (or "from ₱X"), Add button (Add goes to the detail page when there are several options). Out-of-stock → greyed image, name, set + number, "Out of stock", no price, no Add.
- **Images:** `<img loading="lazy" decoding="async" width height srcset="small 146w, normal 488w" sizes="(max-width: 600px) 45vw, 230px">`; first row eager. `<link rel="preconnect" href="https://cards.scryfall.io">`.
- **Detail page** (`/customer/cards/:scryfallId`) loads from the detail endpoint instead of the in-memory list; out-of-stock detail shows card info and "Out of stock".
- `scryfallCatalog.ts`, `sampleCatalog.ts`, the browser-side merge (`inventoryAvailability.ts`) and browser-side `filterCatalog` are removed from the storefront path.

### 6. Speed on the client

- **Client cache:** TanStack Query (`@tanstack/react-query`; the app already uses `@tanstack/react-table`). Query key = request URL. `placeholderData: keepPreviousData` keeps the old grid visible while the next loads; aborted on change.
- **Prefetch:** next page as soon as a page renders; card detail when the pointer rests ~100 ms on a tile.
- **Meta** loaded once per session (and when its `version` changes).
- **Analytics/logging** (if any) never blocks rendering.

### 7. Security hardening (added 2026-12-10, owner approved)

The catalog endpoints become public and heavily used, so this release also closes gaps that exist today regardless of customer accounts:

- **Input limits on public endpoints:** `q` ≤ 100 chars; each list filter ≤ 10 values; query string > 2,000 chars → 414. Bad input → 400, never 500.
- **Error responses:** 500s return a generic `{ "error": "Something went wrong" }` and log the real error server-side; validation 400s keep their specific message. `X-Powered-By` disabled.
- **Security headers on API responses:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`.
- **Security headers on the SPA** (served by Vercel's CDN, so set in the build output `config.json`, not Express): a Content-Security-Policy allowing only self, Scryfall image hosts and the Supabase project URL (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cards.scryfall.io https://svgs.scryfall.io; connect-src 'self' <supabase-url>; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`), plus the three headers above and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Rate limiting:** a Vercel Firewall rate-limit rule configured by the owner in the Vercel dashboard (not code): `/api/catalog*` 300 requests/min per IP, other `/api/*` 120/min per IP, action = 429. Documented in `docs/security.md`.

Deferred to the customer-accounts milestone: customer auth/sessions/CSRF, server-side price and stock re-verification at checkout, payments via a hosted provider, personal data/KYC storage and Data Privacy Act (RA 10173) compliance, per-user rate limits, audit logs.

## Testing expectations

- API tests on PGlite: load the `pg_trgm` extension (`@electric-sql/pglite/contrib/pg_trgm`); seed `catalog_cards` + lots; cover each filter, in-stock vs all, price sort with out-of-stock last, pagination/cap, version-gated cache headers, detail endpoint, version bump on lot create/update/sale.
- Importer: unit-test the filter rule and row mapping on a small fixture file (tokens, digital, art series, DFC images, non-English skipped).
- Web: component tests for URL-state round trip, out-of-stock tile has no price/Add, debounce, pager.

## Left to the builder

- Exact SQL shape (CTE vs subquery, window count vs separate count) — measure with `EXPLAIN ANALYZE` on a full import.
- Streaming parser library choice.
- Exact price band edges and set-dropdown component.
- Whether stale `v` gets `no-store` or a redirect.
- Mobile drawer interaction details, within the existing design tokens in `global.css`.
