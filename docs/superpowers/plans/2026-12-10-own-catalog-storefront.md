# Own Catalog + Fast Storefront Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the customer storefront from our own Postgres catalog of English paper printings, with server-side filtering/paging, versioned CDN caching, and a Green-Gate-style filter-sidebar page.

**Architecture:** A `catalog_cards` table (filled by a streaming Scryfall bulk importer run locally) is joined per request with an aggregate of in-stock `inventory_lots`. Public `/api/catalog*` endpoints return one 60-card page; responses are cached at Vercel's CDN under a `v=<catalog_version>` URL that a middleware bumps on every admin/cron write. The React storefront keeps its shell mounted, holds all filter state in the URL, and uses TanStack Query for caching and prefetch.

**Tech Stack:** Express 4 + `pg` on Vercel, Postgres (Supabase) with `pg_trgm`, PGlite for tests, zod, React 19 + Vite, `@tanstack/react-query`, `stream-json`, vitest + supertest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-own-catalog-storefront-design.md`

## Global Constraints

- Catalog = English paper printings only: keep when `lang` ∈ `CATALOG_LANGS = ["en"]`, `digital === false`, `games` includes `"paper"`, `layout` ∉ {`token`,`double_faced_token`,`emblem`,`art_series`}, `set_type` ∉ {`token`,`memorabilia`}.
- `schema.sql` stays idempotent (`IF NOT EXISTS` everywhere); every new table gets `ENABLE ROW LEVEL SECURITY`.
- Catalog endpoints are public (mounted before `requireAdmin`) and fetched by the browser **without** an `Authorization` header (CDN won't cache authed requests).
- `pageSize` max 60 (default 60); `page` capped at 200.
- Selling price of a lot = `COALESCE(suggested_price_php, buy_price_php_per_copy)`.
- A lot is in stock when `qty > 0 AND NOT is_sold_out`.
- Cache headers: list/detail with current `v` → `public, s-maxage=31536000, immutable`; stale or missing `v` → `no-store`; meta → `public, s-maxage=30, stale-while-revalidate=300`.
- Out-of-stock cards never expose a price or an Add button.
- Importer never deletes `catalog_cards` rows and never touches `inventory_lots`; lot creation never overwrites a catalog row and never calls Scryfall.
- Scryfall requests send `User-Agent: MTGInventoryManager/0.2 (private inventory tool)` and `Accept: application/json`.
- Color filter: `colorMode` ∈ `includes` (default, `color_identity @> $colors`) | `atmost` (`color_identity <@ $colors`) | `exactly` (both); `colorless` (identity empty) and `multicolor` (≥2 colors) are separate booleans ANDed with the pips.
- Lot-level filters (condition, finish when `inStock`, minPrice, maxPrice) narrow lots **before** the per-card summary; summaries group options by (condition, finish, language).
- Public input limits: `q` ≤ 100 chars, each list filter ≤ 10 values, query string > 2,000 chars → 414. 500 responses never expose `error.message`.

## Review Focus

1. **Stale price/stock after a write** — after `POST /api/sales`, the next `GET /api/catalog/meta` returns a higher `version`, so the storefront requests a new URL and sees reduced stock. Pinned in Task 5.
2. **Cards in stock but missing from the catalog** (added before first import, or newer than it) still appear with "In stock" checked. Pinned in Task 5 (insert-if-missing) and Task 6 (search returns inventory-source rows).
3. **Search text with SQL wildcards or quotes** (`%`, `_`, `'`, `Æther`) — treated literally / accent-insensitively, never errors. Pinned in Task 6.
4. **Junk query params** (`page=-3`, `page=abc`, `pageSize=500`, unknown `sort`) — clamped or 400 with a message, never 500. Pinned in Task 8.
5. **Double-faced cards** — tile/detail images come from `card_faces[0]` when top-level `image_uris` is absent; never a blank image. Pinned in Task 2.

---

## File Structure

**API (`apps/api/src`)**
- `db/schema.sql` — modify: `catalog_cards`, indexes, `pg_trgm`, `catalog_version` setting, partial lot index.
- `tests/testDatabase.ts` — modify: load PGlite `pg_trgm`.
- `catalog/scryfallBulk.ts` — create: Scryfall card type, `isCatalogPrinting`, `toCatalogRow`, `normalizeName`.
- `catalog/catalogVersion.ts` — create: `getCatalogVersion`, `bumpCatalogVersion`, `bumpVersionOnWrite` middleware.
- `catalog/catalogRepository.ts` — create: upserts, insert-if-missing, search, detail, meta.
- `catalog/importCatalog.ts` — create: stream → filter → batch upsert → backfill → bump.
- `scripts/importCatalog.ts` — create: CLI entry.
- `routes/catalogRoutes.ts` — rewrite.
- `services/inventoryService.ts`, `app.ts`, `providers/scryfallClient.ts` — modify.

**Shared (`packages/shared/src`)**
- `catalog.ts` — create: `catalogQuerySchema`, `CatalogQuery`, `CatalogCardSummary`, `CatalogPage`, `CatalogCardDetail`, `CatalogLotOption`, `CatalogMeta`. Export from `index.ts`. Remove `CatalogLot` from `types.ts` in Task 11.

**Web (`apps/web/src/features/customer`)**
- `catalogApi.ts` — create: canonical URL builder + fetchers.
- `catalogUrlState.ts` — create: URL ⇄ `CatalogQuery`.
- `useCatalog.ts` — create: query hooks + prefetch.
- `CatalogFilters.tsx`, `CatalogTile.tsx`, `CatalogResults.tsx` — create.
- `CustomerCatalogPage.tsx`, `CustomerCardDetailPage.tsx`, `cart.ts`, `CustomerCartPage.tsx` — rewrite/modify.
- Delete: `catalog.ts`, `catalog.test.ts`, `sampleCatalog.ts`, `scryfallCatalog.ts(+test)`, `inventoryAvailability.ts(+test)`.
- `app/App.tsx`, `app/apiClient.ts`, `main.tsx`, `styles/global.css`, `index.html` — modify.

---

### Task 1: Catalog schema

**Files:**
- Modify: `apps/api/src/db/schema.sql` (append before the RLS block)
- Modify: `apps/api/src/tests/testDatabase.ts`
- Test: `apps/api/src/tests/catalog-schema.test.ts`

**Interfaces:**
- Produces: table `catalog_cards` with columns exactly as spec §1 (`scryfall_id` PK, `oracle_id`, `name`, `name_search`, `set_code`, `set_name`, `set_type`, `collector_number`, `collector_number_sort INTEGER`, `lang`, `rarity`, `colors TEXT[]`, `color_identity TEXT[]`, `mana_value DOUBLE PRECISION`, `type_line`, `primary_types TEXT[]`, `finishes TEXT[]`, `legal_formats TEXT[]`, `image_small`, `image_normal`, `image_large`, `released_at DATE`, `source TEXT NOT NULL DEFAULT 'scryfall_bulk'`, `updated_at TEXT` default UTC text like other tables). Settings row `('catalog_version','1')`.

- [ ] **Step 1: Write the failing test** — `catalog-schema.test.ts`:
  - `it("creates catalog_cards and finds names by trigram substring")`: insert one row (`name_search = 'sol ring'`), `SELECT scryfall_id FROM catalog_cards WHERE name_search ILIKE '%ol ri%'` → 1 row.
  - `it("seeds catalog_version = 1")`: `SELECT value FROM settings WHERE key='catalog_version'` → `'1'`.
  - `it("re-running schema.sql is idempotent")`: exec schema text a second time on the same PGlite without error.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalog-schema` — Expected: FAIL (relation "catalog_cards" does not exist).
- [ ] **Step 3: Implement.** `CREATE EXTENSION IF NOT EXISTS pg_trgm;` then the table; indexes: GIN `name_search gin_trgm_ops`; B-tree `set_code`, `rarity`, `released_at DESC`, `(set_code, collector_number_sort)`, `oracle_id`; GIN `color_identity`, `legal_formats`, `primary_types`, `finishes`; `CREATE INDEX IF NOT EXISTS inventory_lots_in_stock_idx ON inventory_lots (scryfall_id) WHERE qty > 0 AND NOT is_sold_out`; RLS on `catalog_cards`; add `('catalog_version','1')` to the settings seed. In `testDatabase.ts`: `new PGlite({ extensions: { pg_trgm } })` with `import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm"`; export a `createTestDatabaseWithRaw()` variant (or return the PGlite instance alongside) only if the idempotency test needs it.
- [ ] **Step 4: Run** the same command plus the full API suite `pnpm --filter @mtg-inventory/api test` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(api): add catalog_cards table and catalog version setting`

### Task 2: Scryfall card → catalog row mapping

**Files:**
- Create: `apps/api/src/catalog/scryfallBulk.ts`
- Create: `apps/api/src/tests/fixtures/scryfall-bulk-sample.json` (array of ~8 trimmed real Scryfall objects: normal card, DFC with `card_faces` images, token, `art_series`, digital-only, Japanese printing, memorabilia, a card with `Æther` in the name)
- Test: `apps/api/src/tests/scryfallBulk.test.ts`

**Interfaces:**
- Produces:
  - `export const CATALOG_LANGS = ["en"] as const`
  - `export interface ScryfallBulkCard` (only fields used: `id, oracle_id?, name, lang, digital, games, layout, set, set_name, set_type, collector_number, rarity, colors?, color_identity, cmc?, type_line?, finishes, legalities, image_uris?, card_faces?, released_at`)
  - `export interface CatalogRow` — camelCase mirror of `catalog_cards` columns (`scryfallId, oracleId, name, nameSearch, setCode, setName, setType, collectorNumber, collectorNumberSort, lang, rarity, colors, colorIdentity, manaValue, typeLine, primaryTypes, finishes, legalFormats, imageSmall, imageNormal, imageLarge, releasedAt, source`)
  - `isCatalogPrinting(card: ScryfallBulkCard): boolean`
  - `toCatalogRow(card: ScryfallBulkCard, source?: "scryfall_bulk" | "inventory"): CatalogRow`
  - `normalizeName(text: string): string` — NFD, strip combining marks, `æ`→`ae`, lower-case, collapse spaces, trim.

- [ ] **Step 1: Write failing tests:**
  - `isCatalogPrinting` keeps exactly the normal, DFC and `Æther` cards from the fixture; rejects token, art_series, digital, Japanese, memorabilia.
  - `toCatalogRow(dfc).imageNormal` equals `card_faces[0].image_uris.normal`; `typeLine`/`primaryTypes` use the front face (`"Creature — Human"` → `["Creature"]`; `"Legendary Artifact Creature — Golem"` → `["Artifact","Creature"]`).
  - `legalFormats` contains formats whose value is `legal` or `restricted` only.
  - `collectorNumberSort`: `"181s"` → 181, `"★12"` → 12, `"A"` → `null`.
  - `normalizeName("Æther  Vial")` → `"aether vial"`; `normalizeName("Lim-Dûl's Vault")` → `"lim-dul's vault"`.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test scryfallBulk` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the three functions in `scryfallBulk.ts`. Primary types = words in the front-face type line before `—` that are in `["Artifact","Battle","Creature","Enchantment","Instant","Land","Planeswalker","Sorcery","Kindred","Tribal"]`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): map Scryfall bulk cards to catalog rows`

### Task 3: Catalog repository writes + version helpers

**Files:**
- Create: `apps/api/src/catalog/catalogRepository.ts`
- Create: `apps/api/src/catalog/catalogVersion.ts`
- Test: `apps/api/src/tests/catalogRepository.test.ts`

**Interfaces:**
- Consumes: `CatalogRow` (Task 2), `Db` (`db/connection.ts`).
- Produces:
  - `class CatalogRepository { constructor(db: Db) }`
  - `upsertMany(rows: CatalogRow[]): Promise<number>` — one multi-row `INSERT ... ON CONFLICT (scryfall_id) DO UPDATE SET <all columns>, updated_at = now-text`; returns rows written. Caller batches.
  - `insertIfMissing(row: CatalogRow): Promise<void>` — `ON CONFLICT DO NOTHING`.
  - `findInventoryIdsNeedingBackfill(): Promise<string[]>` — distinct in-stock `inventory_lots.scryfall_id` with no catalog row or `source = 'inventory'`.
  - `getCatalogVersion(db: Db): Promise<number>`; `bumpCatalogVersion(db: Db): Promise<number>` (returns new value).

- [ ] **Step 1: Write failing tests:** upsertMany inserts 2 rows then updating one changes `name` and sets `source='scryfall_bulk'`; insertIfMissing on an existing id leaves the bulk row untouched; findInventoryIdsNeedingBackfill returns an id for an in-stock lot with no catalog row and for one whose row has `source='inventory'`, but not for a sold-out lot; bump goes 1→2→3 and get returns 3.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalogRepository` — Expected: FAIL.
- [ ] **Step 3: Implement.** Arrays pass as `text[]` params; `released_at` as ISO date string.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): catalog repository upserts and version helpers`

### Task 4: Streaming importer + CLI

**Files:**
- Create: `apps/api/src/catalog/importCatalog.ts`
- Create: `apps/api/src/scripts/importCatalog.ts`
- Modify: `apps/api/src/providers/scryfallClient.ts` (add raw card fetch), `apps/api/package.json` (dep `stream-json` + `@types/stream-json` dev, script `"catalog:import": "tsx --env-file-if-exists=.env src/scripts/importCatalog.ts"`)
- Test: `apps/api/src/tests/importCatalog.test.ts`

**Interfaces:**
- Consumes: Task 2 functions, Task 3 repository/version.
- Produces:
  - `ScryfallClient.getBulkCard(scryfallId: string): Promise<ScryfallBulkCard>` (raw `/cards/:id`).
  - `ScryfallClient.getBulkDownloadUri(type: "default_cards"): Promise<string>` (from `/bulk-data`).
  - `importCatalog(deps: { source: NodeJS.ReadableStream; repository: CatalogRepository; db: Db; fetchCard: (id: string) => Promise<ScryfallBulkCard>; batchSize?: number; log?: (line: string) => void }): Promise<{ seen: number; kept: number; upserted: number; backfilled: number; version: number }>` — streams a top-level JSON array with `stream-json`'s `StreamArray`, filters with `isCatalogPrinting`, upserts in batches (default 1000), then backfills every id from `findInventoryIdsNeedingBackfill()` via `fetchCard` (≥110 ms between calls; skip+log failures), then `bumpCatalogVersion`.

- [ ] **Step 1: Write failing test:** run `importCatalog` with `source = fs.createReadStream(fixture)`, `batchSize: 3`, a fake `fetchCard` returning a fixture card for one seeded in-stock lot whose id isn't in the fixture → result `{ seen: 8, kept: 3, upserted: 3, backfilled: 1 }`, version incremented by 1, catalog has 4 rows; a second run leaves row count at 4 (no duplicates, nothing deleted).
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test importCatalog` — Expected: FAIL.
- [ ] **Step 3: Implement** `importCatalog`, the two client methods (use the existing private `request`), and the CLI: `createDatabase()`, get download URI, `fetch` it, pipe `Readable.fromWeb(response.body)` into `importCatalog`, print the summary, exit non-zero on error.
- [ ] **Step 4: Run** — Expected: PASS; `pnpm --filter @mtg-inventory/api typecheck` clean.
- [ ] **Step 5: Commit** `feat(api): streaming Scryfall catalog importer`

### Task 5: Version bump on writes + catalog row on lot create

**Files:**
- Modify: `apps/api/src/catalog/catalogVersion.ts` (add middleware)
- Modify: `apps/api/src/app.ts`, `apps/api/src/services/inventoryService.ts`
- Test: `apps/api/src/tests/catalogVersion.test.ts`

**Interfaces:**
- Consumes: `bumpCatalogVersion` (Task 3), `CatalogRepository.insertIfMissing` (Task 3).
- Produces: `bumpVersionOnWrite(db: Db): express.RequestHandler` — for methods other than GET/HEAD/OPTIONS, wraps `response.end` so that when `statusCode < 400` it awaits `bumpCatalogVersion(db)` before calling the original `end` (on bump error: log and still end). Also bumps for `GET /cron/*` (cron jobs are GETs that write). Mounted in `app.ts` as `app.use("/api", bumpVersionOnWrite(db))` **after** the public `catalogRoutes` and **before** `cronRoutes` and the admin routers, so it wraps every write.
- `InventoryService` constructor gains `catalogRepository: CatalogRepository`; `createLot` calls `catalogRepository.insertIfMissing(lotToCatalogRow(lot))` after creating the lot, where `lotToCatalogRow` (exported from `catalogRepository.ts`) maps lot fields (name, set, number, rarity, color identity, `imageUris.small/normal/large`) with `source: "inventory"`, `lang: "en"`, empty arrays/nulls elsewhere.

- [ ] **Step 1: Write failing supertest tests** (use the app factory the existing `auth.test.ts` uses, with a fake token verifier):
  - `POST /api/inventory` (valid lot) → 201, version +1, `catalog_cards` has a `source='inventory'` row for that id.
  - `POST /api/inventory` for an id already in the catalog from bulk → row unchanged.
  - `PATCH /api/inventory/:id`, `DELETE /api/inventory/:id`, `POST /api/sales`, `PATCH /api/settings`, `GET /api/cron/refresh-prices` (with cron secret; uses fake TCGCSV) → each bumps version by 1. **Note:** cron is a GET — the middleware must also bump for `GET /api/cron/*`; test pins it.
  - `GET /api/inventory` → version unchanged; a 400 `POST /api/inventory` → unchanged.
  - Review Focus #1: after `POST /api/sales`, `GET /api/catalog/meta` (Task 8 — mark this one `it.todo` until Task 8, then enable) returns the new version.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalogVersion` — Expected: FAIL.
- [ ] **Step 3: Implement** middleware (bump when non-GET, or path starts with `/cron/`), wiring in `app.ts` (construct `CatalogRepository`, pass to `InventoryService`), `insertIfMissing` in `createLot`.
- [ ] **Step 4: Run** full API suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): bump catalog version on writes; catalog row on lot create`

### Task 6: Catalog search query

**Files:**
- Create: `packages/shared/src/catalog.ts`; modify `packages/shared/src/index.ts`
- Modify: `apps/api/src/catalog/catalogRepository.ts`
- Test: `apps/api/src/tests/catalogSearch.test.ts`

**Interfaces:**
- Produces (shared):
  - `catalogQuerySchema` (zod, coerces strings): `q?: string (max 100)`, `colors?: ("W"|"U"|"B"|"R"|"G")[]` (comma list), `colorMode: "includes"|"atmost"|"exactly"` default `includes`, `colorless?: boolean`, `multicolor?: boolean`, `rarity?: string[]`, `finish?: ("nonfoil"|"foil"|"etched")[]`, `condition?: ("NM"|"LP"|"MP"|"HP"|"DMG")[]`, `format?: string[]`, `set?: string[]`, `type?: string[]`, `minPrice?: number ≥0`, `maxPrice?: number ≥0`, `inStock: boolean` default `true`, `sort: "newest"|"name-asc"|"name-desc"|"price-asc"|"price-desc"|"mv-asc"|"mv-desc"|"release-desc"` default `newest`, `page: int` default 1 (min 1, values >200 → 200), `pageSize: int` default 60 (1..60).
  - `type CatalogQuery = z.infer<typeof catalogQuerySchema>`
  - `interface CatalogLotOption { inventoryLotId: number; condition: string; finish: string; language: string; qty: number; pricePhp: number }`
  - `interface CatalogCardSummary { scryfallId; name; setCode; setName; collectorNumber; rarity; imageSmall: string|null; imageNormal: string|null; stockQty: number; fromPricePhp: number|null; optionCount: number; conditions: string[]; finishes: string[]; languages: string[]; soleOption: CatalogLotOption|null }` (price fields null when `stockQty === 0`; `soleOption` set only when `optionCount === 1` — the tile's direct Add uses it; it's the single matching lot with the most qty if one option spans several lots)
  - `interface CatalogPage { items: CatalogCardSummary[]; total: number; page: number; pageSize: number; totalPages: number; version: number }` (`totalPages = min(200, ceil(total/pageSize))`)
- Produces (API): `CatalogRepository.search(query: CatalogQuery): Promise<{ items: CatalogCardSummary[]; total: number }>`

Query shape (the algorithm the tests don't fully determine):

```sql
WITH lots AS (                       -- in-stock lots narrowed by lot-level filters
  SELECT scryfall_id, condition, foil_type, language, qty,
         COALESCE(suggested_price_php, buy_price_php_per_copy) AS price, created_at
  FROM inventory_lots
  WHERE qty > 0 AND NOT is_sold_out
    AND ($cond::text[] IS NULL OR condition = ANY($cond))
    AND ($finish::text[] IS NULL OR NOT $inStock OR foil_type = ANY($finish))
    AND ($min::float8 IS NULL OR COALESCE(suggested_price_php, buy_price_php_per_copy) >= $min)
    AND ($max::float8 IS NULL OR COALESCE(suggested_price_php, buy_price_php_per_copy) <= $max)
), stock AS (
  SELECT scryfall_id, SUM(qty) AS qty, MIN(price) AS from_price,
         COUNT(DISTINCT (condition, foil_type, language)) AS options,
         ARRAY_AGG(DISTINCT condition) AS conditions, ARRAY_AGG(DISTINCT foil_type) AS finishes,
         ARRAY_AGG(DISTINCT language) AS languages, MAX(created_at) AS newest
  FROM lots GROUP BY scryfall_id
)
SELECT c.*, s.*, COUNT(*) OVER () AS total
FROM catalog_cards c
{JOIN | LEFT JOIN} stock s USING (scryfall_id)   -- JOIN when inStock or any lot-level filter is set
WHERE <catalog filters>
ORDER BY <sort>, c.name, c.scryfall_id
LIMIT $pageSize OFFSET ($page-1)*$pageSize
```

Sorts: `newest` → `s.newest DESC NULLS LAST, c.released_at DESC`; `price-*` → `s.from_price ASC|DESC NULLS LAST`; `name-*` → `c.name`; `mv-*` → `c.mana_value NULLS LAST`; `release-desc` → `c.released_at DESC`. Search: `c.name_search ILIKE '%' || $q || '%' ESCAPE '\'` where `$q = normalizeName(q)` with `\ % _` escaped. When the page is past the end, `COUNT(*) OVER()` yields no rows — run a separate `count(*)` only in that case.

- [ ] **Step 1: Write failing tests** with a seeded catalog (~10 cards across colors/rarities/sets/types/formats) and lots:
  - default query returns only in-stock cards, newest lot first.
  - `inStock=false` returns all catalog cards; out-of-stock items have `stockQty 0`, `fromPricePhp null`.
  - colors `U,B` × each mode: includes → UB and UBR cards; atmost → U, B, UB, colorless; exactly → UB only. `colorless=true` → identity `{}` only; `multicolor=true` → ≥2 colors.
  - rarity, set, type, format filters each narrow correctly.
  - lot narrowing: card with NM ₱300 + HP ₱80; `condition=NM` → `fromPricePhp 300, optionCount 1`; no filter → `80, 2`; `minPrice=100` → `300`.
  - language grouping: NM nonfoil `en` + NM nonfoil `ja` lots → `optionCount 2`, `languages ["en","ja"]`.
  - `price-asc` with `inStock=false` → in-stock cards first ascending, out-of-stock last.
  - Review Focus #3: `q="%"`, `q="_"`, `q="o'"` return without error (and `%` matches nothing literal-free); `q="aether"` finds `Æther Vial`.
  - Review Focus #2: an in-stock lot whose only catalog row has `source='inventory'` appears under default query.
  - pagination: pageSize 2 → `total` correct, page 2 has the next 2, page past end returns `items []` with correct `total`.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalogSearch` — Expected: FAIL.
- [ ] **Step 3: Implement** `catalogQuerySchema` + types and `search()` (build WHERE from parameterised fragments; never interpolate user text).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: server-side catalog search query`

### Task 7: Card detail + meta queries

**Files:**
- Modify: `packages/shared/src/catalog.ts`, `apps/api/src/catalog/catalogRepository.ts`
- Test: `apps/api/src/tests/catalogDetail.test.ts`

**Interfaces:**
- Produces (shared):
  - `interface CatalogCardDetail { card: CatalogCardSummary & { typeLine: string|null; manaValue: number|null; colorIdentity: string[]; legalFormats: string[]; imageLarge: string|null; releasedAt: string|null }; options: CatalogLotOption[]; otherPrintings: CatalogCardSummary[]; version: number }` — options sorted by price ascending; `otherPrintings` = in-stock printings sharing `oracle_id`, excluding this one.
  - `interface CatalogMeta { version: number; sets: { code: string; name: string; releasedAt: string|null }[]; types: string[]; formats: string[]; rarities: string[] }` — sets ordered `released_at DESC`; formats fixed list `["commander","modern","standard","pioneer","legacy","vintage","pauper"]`; types = distinct `unnest(primary_types)` sorted. Price bands are client constants (Task 10), so the spec's `priceBands`/`iconSvgUri` meta fields are dropped.
- Produces (API): `getDetail(scryfallId: string): Promise<Omit<CatalogCardDetail,"version"> | null>`, `getMeta(): Promise<Omit<CatalogMeta,"version">>`.

- [ ] **Step 1: Write failing tests:** detail for a card with 2 lots (one `ja`) returns both options with language, sorted by price; out-of-stock card returns `options []`, `stockQty 0`, `fromPricePhp null`; unknown id → `null`; `otherPrintings` lists another in-stock printing with the same oracle id; meta returns seeded sets newest first and distinct types.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalogDetail` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): catalog card detail and meta queries`

### Task 8: Public catalog routes with versioned caching

**Files:**
- Rewrite: `apps/api/src/routes/catalogRoutes.ts`
- Modify: `apps/api/src/app.ts` (pass `CatalogRepository` + `db` instead of `InventoryService`)
- Test: `apps/api/src/tests/catalogRoutes.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 6, 7.
- Produces: `catalogRoutes(repository: CatalogRepository, db: Db): Router` with `GET /catalog/meta`, `GET /catalog` (query `v` + `catalogQuerySchema`), `GET /catalog/cards/:scryfallId` (query `v`). Old `toCatalogLot` and the all-lots response are removed.

- [ ] **Step 1: Write failing supertest tests:**
  - `/api/catalog/meta` → 200, `Cache-Control: public, s-maxage=30, stale-while-revalidate=300`, body has `version`.
  - `/api/catalog?v=<current>` → `Cache-Control: public, s-maxage=31536000, immutable`, body shape `CatalogPage` with `version`.
  - `/api/catalog?v=<stale>` and without `v` → same body, `Cache-Control: no-store`.
  - detail current `v` → immutable header; unknown id → 404 `{ error }`.
  - Review Focus #4: `page=-3` → page 1; `page=999` → page 200; `pageSize=500` → 400 with message; `sort=bogus` → 400; `page=abc` → 400; none of them 500.
  - Requests need no auth header (public).
  - Enable the Task 5 `it.todo` (meta version rises after a sale).
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test catalogRoutes` — Expected: FAIL.
- [ ] **Step 3: Implement.** zod errors → 400 `{ error: issues[0].message }` (route-local try/catch or a small error check before the generic 500 handler).
- [ ] **Step 4: Run** full API suite + typecheck — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): public versioned catalog endpoints`

### Task 9: Web data layer (URL state, API client, query hooks)

**Files:**
- Create: `apps/web/src/features/customer/catalogUrlState.ts`, `catalogApi.ts`, `useCatalog.ts`
- Modify: `apps/web/package.json` (`@tanstack/react-query`), `apps/web/src/main.tsx` (QueryClientProvider, `staleTime: Infinity` for catalog queries since URLs are versioned)
- Test: `apps/web/src/features/customer/catalogUrlState.test.ts`, `catalogApi.test.ts`

**Interfaces:**
- Consumes: shared `CatalogQuery`, `CatalogPage`, `CatalogCardDetail`, `CatalogMeta`.
- Produces:
  - `parseCatalogSearch(search: string): CatalogQuery` (via `catalogQuerySchema.safeParse`, falling back to defaults per invalid field)
  - `serializeCatalogQuery(query: CatalogQuery): string` — omits defaults; fixed key order; sorted list values; `""` for all-defaults.
  - `catalogListUrl(query: CatalogQuery, version: number): string` → `/api/catalog?v=N&<serializeCatalogQuery>`; same default-omission rule, so identical queries always produce identical URLs (one CDN cache entry each).
  - `fetchCatalogMeta(signal?)`, `fetchCatalogPage(query, version, signal?)`, `fetchCatalogCard(scryfallId, version, signal?)` — plain `fetch`, **no Authorization header**, throw on non-2xx.
  - Hooks: `useCatalogMeta()`, `useCatalogPage(query)` (`placeholderData: keepPreviousData`; enabled once meta version known; after success prefetches `page+1` when `page < totalPages`), `useCatalogCard(scryfallId)`, `usePrefetchCatalogCard(): (scryfallId: string) => void`.

- [ ] **Step 1: Write failing tests:** round trip `serialize(parse(s))` is stable for a full query; `{colors:["B","U"]}` and `{colors:["U","B"]}` serialize identically; defaults serialize to `""`; `parseCatalogSearch("?page=abc&colors=U")` → `page 1, colors ["U"]`; `catalogListUrl` puts `v` first; `fetchCatalogPage` calls `fetch` with no `Authorization` header (spy on `globalThis.fetch`).
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/web test catalogUrlState catalogApi` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): catalog URL state, API client and query hooks`

### Task 10: Storefront page (layout A)

**Files:**
- Create: `apps/web/src/features/customer/CatalogFilters.tsx`, `CatalogTile.tsx`, `CatalogResults.tsx`
- Rewrite: `apps/web/src/features/customer/CustomerCatalogPage.tsx`
- Modify: `apps/web/src/features/customer/cart.ts`, `apps/web/src/styles/global.css` (use existing tokens), `apps/web/index.html` (`<link rel="preconnect" href="https://cards.scryfall.io">`)
- Test: `apps/web/src/features/customer/CustomerCatalogPage.test.tsx`, `cart.test.ts`

**Interfaces:**
- Consumes: Task 9 hooks/helpers.
- Produces:
  - `CustomerCatalogPage({ onViewDetails, onAddToCart }: { onViewDetails: (scryfallId: string) => void; onAddToCart: (item: Omit<CartItem, "quantity">) => void })`
  - In `cart.ts`: `CartItem` gains `language: string`; `toCartItem(card: CatalogCardSummary, option: CatalogLotOption): Omit<CartItem, "quantity">` with `id = \`lot-${option.inventoryLotId}\``, `setLabel = \`${setCode} #${collectorNumber}\``, `imageUrl = imageNormal ?? ""`, `stock = option.qty`. — reads query from `location.search`, writes with `history.pushState` (`replaceState` while typing in search), listens to `popstate`; search input debounced 300 ms; any filter change resets `page` to 1.
  - `CatalogFilters({ query, meta, onChange })` — sidebar per spec §5: color pips + mode select (`Includes`/`At most`/`Exactly`), Colorless, Multicolor; price bands (`<50`, `50–200`, `200–1000`, `1000+`) + custom min/max; rarity; finish; condition; format; set (searchable select from meta); type. When `inStock` is false, shows hint "Price and condition filters apply to in-stock cards." Collapses to a "Filters" drawer under 768px.
  - `CatalogTile({ card, eager, onOpen, onHover })` — in-stock: image, name, `SET #num`, condition/finish or `N options`, `₱X` or `from ₱X`, Add (with `soleOption` → adds `toCartItem(card, soleOption)` directly; with `optionCount > 1` → opens the detail page to choose); out-of-stock: `.out` greyed, "Out of stock", no price, no button. `<img loading={eager?"eager":"lazy"} decoding="async" width={146} height={204} srcSet="{small} 146w, {normal} 488w" sizes="(max-width: 600px) 45vw, 230px">`. Shows "JP" hint when `languages` includes non-`en`. `onHover` fires after 100 ms pointer rest → card prefetch.
  - `CatalogResults({ page, view, onPage, ... })` — "1–60 of N", Reset filters, grid/list, numbered pager; when `total > 12000` shows "Showing the first 12,000 — narrow your filters."
- Only the results area shows a loading state; the shell and sidebar never unmount between queries.

- [ ] **Step 1: Write failing tests** (mock `fetch` with a meta + page fixture):
  - renders tiles from the API page; out-of-stock tile has no `₱` text and no button.
  - Add on a tile with `soleOption` calls `onAddToCart` with `{ id: "lot-<id>", language }`; Add on a 2-option tile calls `onViewDetails` instead.
  - clicking the Blue pip pushes `?colors=U` and requests `/api/catalog?v=…&colors=U`.
  - typing "sol" fires one request after 300 ms (fake timers), not one per key.
  - changing a filter while on page 3 resets to page 1.
  - `popstate` to a previous URL re-renders that query.
  - unchecking "In stock" shows the price/condition hint.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/web test CustomerCatalogPage` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): filter-sidebar storefront on server-side catalog`

### Task 11: Detail page, cart language, App wiring, remove old path

**Files:**
- Rewrite: `apps/web/src/features/customer/CustomerCardDetailPage.tsx`
- Modify: `apps/web/src/features/customer/CustomerCartPage.tsx`, `apps/web/src/app/App.tsx`, `apps/web/src/app/apiClient.ts` (drop `fetchCatalogLots`), `apps/web/src/app/App.test.tsx`, `packages/shared/src/types.ts` (drop `CatalogLot`)
- Delete: `catalog.ts`, `catalog.test.ts`, `sampleCatalog.ts`, `scryfallCatalog.ts`, `scryfallCatalog.test.ts`, `inventoryAvailability.ts`, `inventoryAvailability.test.ts`
- Test: `apps/web/src/features/customer/CustomerCardDetailPage.test.tsx`, `cart.test.ts`

**Interfaces:**
- Consumes: `useCatalogCard` (Task 9), `CatalogLotOption` (Task 7).
- Produces:
  - Uses `toCartItem` from `cart.ts` (Task 10).
  - `CustomerCardDetailPage({ scryfallId, onAddToCart, onBackToCatalog, onViewDetails })` — loads via `useCatalogCard`; lists every option (condition · finish · language badge for non-`en` · qty · ₱price · Add); out-of-stock → card info + "Out of stock", no price; other in-stock printings link to their detail.
  - `App` drops `customerCards` state and `onCatalogLoaded`; routes `/customer/cards/:scryfallId`; "Back to catalog" restores the previous catalog URL (history back when it came from the catalog, else `/customer`).

- [ ] **Step 1: Write failing tests:** detail lists a `ja` option with a "JP" badge and adds `{ id: "lot-7", language: "ja" }` to cart; out-of-stock detail has no `₱` and no Add; `addCartItem` keeps `lot-7` (ja) and `lot-8` (en) as separate lines; cart page shows the JP badge; update `App.test.tsx` "confirms customer add to cart…" to go through the detail page with mocked catalog fetches.
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/web test` — Expected: FAIL.
- [ ] **Step 3: Implement**, delete old files, remove dead imports.
- [ ] **Step 4: Run** `pnpm test` and `pnpm typecheck` at the repo root — Expected: all PASS, no references to deleted modules.
- [ ] **Step 5: Commit** `feat(web): catalog detail page and language-aware cart; remove Scryfall browse path`

### Task 12: Security hardening

**Files:**
- Create: `apps/api/src/http/securityHeaders.ts`, `docs/security.md`
- Modify: `apps/api/src/app.ts` (disable `x-powered-by`, mount headers + query-length guard first, generic 500 handler), `packages/shared/src/catalog.ts` (list filters `.max(10)`), `scripts/build-vercel.mjs` (SPA headers route)
- Test: `apps/api/src/tests/security.test.ts`, `scripts/build-vercel.test.mjs` or a vitest test under `apps/api/src/tests/` that imports the exported config builder

**Interfaces:**
- Consumes: `catalogQuerySchema` (Task 6), catalog routes (Task 8).
- Produces:
  - `securityHeaders(): express.RequestHandler` — sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` on every API response.
  - `rejectLongQueryStrings(maxLength = 2000): express.RequestHandler` — 414 `{ error: "Query string too long" }` when `request.originalUrl` after `?` exceeds `maxLength`.
  - Generic error handler: `console.error(error)`; zod errors → 400 `{ error: <first issue message> }`; everything else → 500 `{ error: "Something went wrong" }`.
  - `scripts/build-vercel.mjs` exports `buildRoutes(supabaseUrl: string)` used when writing `config.json`; inserts before `{ handle: "filesystem" }` a route `{ src: "^/(?!api/).*", headers: {...}, continue: true }` with the spec §7 CSP (connect-src gets `process.env.VITE_SUPABASE_URL`, falling back to the URL hard-coded in `apps/web/src/app/auth.ts`), the three headers above, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
  - `docs/security.md`: what is protected and how; the exact Vercel Firewall rules for the owner to create (`/api/catalog*` 300 req/min per IP; other `/api/*` 120 req/min per IP; action 429); the deferred-to-accounts list from spec §7.

- [ ] **Step 1: Write failing tests:**
  - any `GET /api/health` response has the three headers and no `X-Powered-By`.
  - `GET /api/catalog?q=<101 chars>` → 400; `colors=W,U,B,R,G,W,U,B,R,G,W` (11 values) → 400; a 2,100-char query string → 414.
  - a route that throws `new Error("relation catalog_cards does not exist")` (add via a test-only router on the app instance) → 500 body exactly `{ "error": "Something went wrong" }`.
  - `buildRoutes("https://x.supabase.co")` → the SPA header route's CSP contains `connect-src 'self' https://x.supabase.co` and `frame-ancestors 'none'`, and the route precedes `{ handle: "filesystem" }`; `/api` route has no CSP.
  - admin route without a token still → 401 (regression guard).
- [ ] **Step 2: Run** `pnpm --filter @mtg-inventory/api test security` — Expected: FAIL.
- [ ] **Step 3: Implement.** Check the existing admin-route tests still pass with the new error handler (some may assert old `error.message` bodies — update them to the 400/500 contract).
- [ ] **Step 4: Run** `pnpm test && pnpm typecheck` — Expected: PASS. Then `pnpm build` and open the built SPA via the preview tool: no CSP violations in the console on `/customer`, the detail page, and the admin login (Supabase auth call allowed).
- [ ] **Step 5: Commit** `feat: security headers, input limits, generic 500s, firewall runbook`

### Task 13: End-to-end verification

**Files:** none (verification only; fix-forward in the owning task's files if anything fails)

- [ ] **Step 1:** `pnpm test && pnpm typecheck && pnpm build` at repo root — Expected: all succeed.
- [ ] **Step 2:** With a **local or branch** database (not production unless the owner says so) set in `apps/api/.env`, run `pnpm --filter @mtg-inventory/api catalog:import` — Expected: summary with `kept` ≈ 80–100k, finishes in minutes, peak memory well under 1 GB.
- [ ] **Step 3:** `EXPLAIN ANALYZE` the default query, `inStock=false` + `q=sol`, and `inStock=false` + `colors=U&colorMode=atmost&format=commander&sort=price-asc` — Expected: each < 100 ms; trigram index used for `q`.
- [ ] **Step 4:** Start the dev server via the preview tool, open `/customer`: filters update only the results area, URL reflects state, back/forward works, next page loads instantly (prefetched), out-of-stock tiles show no price, phone width shows the Filters drawer. Screenshot for the owner.
- [ ] **Step 5:** After deploy (owner's call), request the same `/api/catalog?v=…` twice and confirm `x-vercel-cache: HIT` on the second; confirm the SPA response carries the CSP header; remind the owner to create the Firewall rules from `docs/security.md`.
