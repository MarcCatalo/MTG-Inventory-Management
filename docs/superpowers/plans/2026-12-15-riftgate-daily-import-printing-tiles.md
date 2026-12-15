# Riftgate rename, daily import, printing tiles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename the app to Riftgate, run the catalog import nightly only when a new set exists, and turn the card page's printings into tiles with an add-to-cart modal.

**Architecture:** Three branches/PRs off `main`. Web is React + TanStack Query (`apps/web`), API is Express + Postgres (`apps/api`), shared types in `packages/shared`.

**Tech Stack:** TypeScript, React, Vitest + Testing Library, pg-mem/Postgres test DB, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-15-riftgate-daily-import-printing-tiles-design.md`

## Global Constraints
- Storefront name "Riftgate"; admin/login name "Riftgate Vault". Package names, repo and Vercel project unchanged.
- Import cron `7 16 * * *` (00:07 PHT). Manual dispatch always imports.
- Commits authored by the owner only; no Co-Authored-By/Claude trailers.
- API tests: run with `--maxWorkers=2` on this machine (timeouts otherwise).

## Review Focus
- First scheduled run with no stored set list → must import (not skip).
- A set that yields no catalog printings (e.g. non-English only) must not trigger an import every night → compare against the *Scryfall* set list stored at last import, not against `catalog_cards`.
- Sets with a future `released_at` (spoilers) → not "new" until their release date in PH time.
- Modal for a printing whose lots are still loading → shows a loading line, no stale rows from another printing.
- Catalog tile Add when the sole in-stock printing has 2+ lots → opens modal, never silently picks one.

---

### Task 1: Rename (branch `feat/riftgate-rename`)
**Files:** `apps/web/src/app/App.tsx`, `apps/web/src/app/LoginPage.tsx`, `apps/web/index.html`, `apps/web/src/app/App.test.tsx`, `README.md`, `apps/api/src/server.ts`
- [ ] Update App.test.tsx heading expectations from "Mana Hub" to "Riftgate"; run, see fail.
- [ ] Replace "Mana Hub" → "Riftgate", "MTG Inventory" → "Riftgate Vault", brand mark letter → "R", `<title>` → "Riftgate", README title, API log line.
- [ ] Web tests pass; build; commit.

### Task 2: Nightly import with new-set check (branch `feat/nightly-catalog-import`)
**Files:** Create `apps/api/src/catalog/newSets.ts`, `apps/api/src/tests/newSets.test.ts`. Modify `apps/api/src/providers/scryfallClient.ts`, `apps/api/src/scripts/importCatalog.ts`, `.github/workflows/catalog-import.yml`.
**Interfaces:**
- `type ScryfallSet = { code: string; set_type: string; released_at?: string; digital: boolean; card_count: number }`
- `releasedSetCodes(sets: ScryfallSet[], today: string): string[]` — non-digital, `card_count > 0`, `released_at <= today`, set_type not token/memorabilia; sorted.
- `newSetCodes(current: string[], imported: string[] | null): string[]` — `null` (never stored) → `current`.
- `getImportedSetCodes(db): Promise<string[] | null>` / `saveImportedSetCodes(db, codes): Promise<void>` — `settings` key `catalog_imported_sets`, JSON array, upsert.
- `manilaToday(now: Date): string` — "YYYY-MM-DD" in Asia/Manila.
- `ScryfallClient.getSets(): Promise<ScryfallSet[]>` (`GET /sets`).
- Script flag `--if-new-sets`: fetch sets, skip with a log line when `newSetCodes` is empty; after a successful import (with or without the flag) save the current list.
- [ ] Tests: releasedSetCodes filters digital/empty/future/token sets; newSetCodes null → all, no change → [], one new → [code]; settings round-trip on test DB; manilaToday(2026-12-15T16:07Z) = "2026-12-16".
- [ ] Implement; tests pass; workflow cron `7 16 * * *` runs with `--if-new-sets` on schedule only; commit.

### Task 3: Printing tiles + add modal (branch `feat/printing-tiles-modal`)
**Files:** Create `apps/web/src/features/customer/PrintingTile.tsx`, `AddToCartModal.tsx`, `AddToCartModal.test.tsx`. Modify `CustomerCardDetailPage.tsx` (+test), `CatalogTile.tsx`, `CatalogResults.tsx`/`CustomerCatalogPage.tsx` (pass `onChooseOptions`), `CustomerCatalogPage.test.tsx`, `styles/global.css`.
**Interfaces:**
- `PrintingTile({ printing: CatalogCardSummary, onSelect(id) })` — compact tile; dimmed when `stockQty === 0`.
- `AddToCartModal({ scryfallId, initial?: CatalogCardDetail, onAdd(item), onClose })` — uses `useCatalogCard(scryfallId)`; rows from `detail.options`: `condition · finish`, language badge, price, "N left", Add (`aria-label="Add {condition} {finish}[ {badge}] to cart"`). Escape/backdrop/Cancel close. Add → `onAdd(toCartItem(card, option))` then `onClose()`.
- Detail page: "Available options" = grid of [this printing if in stock, ...otherPrintings with stock]; "Other printings (n)" = grid of out-of-stock others; clicking an available tile opens the modal, an out-of-stock tile calls `onViewDetails`.
- CatalogTile Add: `soleOption` → add directly; single in-stock printing with `optionCount > 1` → open modal for `card.scryfallId`; several printings → open card page (unchanged).
- [ ] Tests: detail page renders available tiles and other tiles; clicking an available tile shows a dialog listing each lot's condition, price and qty; Add calls onAddToCart with that lot and closes; out-of-stock tile navigates; catalog tile with optionCount 2 and one printing opens dialog.
- [ ] Implement; web tests + typecheck + build pass; browser check; commit.
