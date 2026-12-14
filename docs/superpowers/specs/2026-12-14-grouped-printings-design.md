# Grouped Printings in the Storefront — Design (short)

Date: 2026-12-14 · Status: approved in conversation (owner chose "grouped + toggle")
Builds on: `2026-12-10-own-catalog-storefront-design.md`

## Why
The catalog holds ~99k *printings* of ~33k *cards*. Basic lands and staples (Sol Ring, Counterspell) appear dozens of times, cluttering the grid. Shoppers mostly want "this card, cheapest copy"; collectors want a specific printing.

## Approaches considered
- **Grouped by default + "Show every printing" toggle — chosen.** Clean grid, prices still on tiles ("from ₱X"), collectors keep a path.
- Grouped only — simpler, but hides the per-printing grid some shoppers use.
- Separate printings (today) — exact price per printing on the grid, but cluttered.

## Design
- **Group key:** `COALESCE(oracle_id, scryfall_id)` (same card, all printings).
- **Query param:** `printings=grouped|all`, default `grouped`; serialized only when `all`. UI: "Show every printing" checkbox next to "In stock".
- **Filters apply to printings first.** A card appears if any of its printings passes every filter; its counts and "from" price come only from matching printings.
- **Representative printing (the tile's image, set and link):** cheapest matching in-stock printing; otherwise the newest-released matching printing (ties → scryfall id).
- **Tile (grouped):** `stockQty` = in-stock copies across matching printings, `fromPricePhp` = cheapest across them; new fields `printingCount` (matching printings) and `inStockPrintingCount`.
  - One in-stock printing → today's tile (condition · finish or "N options"; Add adds directly when it has a single option).
  - Several in-stock printings → "N printings in stock", "from ₱X", Add opens the card page.
  - Out of stock with several printings → "Out of stock · N printings".
  - Condition/finish/language chips and the JP hint come from the representative printing (my call: keeps the query simple; the card page shows all).
- **Sorting (grouped):** newest = latest lot across the group; price = the group's cheapest; name/mana value from the card; release = the group's newest printing.
- **Paging/counts:** pages and totals count cards (groups), still 35 per page and capped at 343 pages.
- **Card page:** lists **all printings** of the card (not only in-stock ones): in-stock first by price, then newest release; up to 100 shown, with the total. Each row: set, number, "from ₱X · N in stock" or "Out of stock"; clicking switches to that printing, whose options/prices show above.
- **"all" mode** behaves exactly as today (`printingCount` 1).

## Cost / risk (measured on production data, 2026-12-14)
- First version (window functions over full rows): **2.3 s** worst case (no filters, out-of-stock included); the sort spilled ~34 MB to disk.
- Shipped version: group on narrow columns with a hash aggregate, pick the representative from the few stocked printings (or a plain MAX for the newest release), join full details for the page's 35 rows only, with `SET LOCAL work_mem = '32MB'` for that transaction: **~0.6 s** worst case, no disk spill.
- The default view ("In stock" ticked) only touches stocked printings and stays fast; the worst case runs once per query per catalog version, then the CDN serves it.
- Follow-up if needed: a pre-grouped `catalog_groups` table refreshed by the import.
