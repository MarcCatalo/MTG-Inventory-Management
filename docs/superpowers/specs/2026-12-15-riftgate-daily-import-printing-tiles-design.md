# Riftgate rename, daily import, printing tiles — Design (short)

Date: 2026-12-15 · Status: approved in conversation
Builds on: `2026-12-14-grouped-printings-design.md`

Shipped as three small PRs, in this order.

## 1. Rename to Riftgate
- Storefront: "Riftgate" (header, browser tab). Admin side and login: "Riftgate Vault". README title.
- Unchanged (my call, avoids breaking deploys): package names `@mtg-inventory/*`, GitHub repo, Vercel project.

## 2. Daily catalog import at 12am PH time
- Cron `7 16 * * *` (00:07 PHT). Off the top of the hour, where GitHub delays scheduled jobs most.
- Before importing, compare Scryfall `/sets` (released, non-digital, with cards) with set codes in `catalog_cards`. No new set → exit successfully without importing. `workflow_dispatch` always runs the full import.
- The import upserts in place, so the store stays up; midnight just keeps heavy DB work off shopping hours. Price refresh stays at 21:00 UTC (05:00 PHT).
- Approaches: daily GitHub Action with an early exit (chosen: one file, no new secrets) vs. a Vercel cron that triggers the Action (needs a GitHub token in Vercel, Hobby cron limits).

## 3. Card page: printing tiles + add-to-cart window
- **Available options:** compact catalog-style tiles, 3–4 across (2 on phones), one per *in-stock printing* of the card, the opened printing first. Tile: image, set, number, "from ₱X", "N in stock".
- **Other printings:** the same grid for out-of-stock printings, dimmed; clicking opens that printing's page (as today).
- **Clicking an available tile** opens a modal: one row per stocked lot (condition · finish · language badge), price, quantity left, Add. Add puts it in the cart and closes the modal. The modal loads lots from the printing's detail endpoint (already CDN-cached); the opened printing's lots are already loaded.
- **Catalog tile's direct Add** (single in-stock printing): opens the same modal when that printing has more than one lot; adds directly when it has exactly one.
- Approaches: modal per printing (chosen, the owner's request) vs. inline expanding rows (less focus on condition choice) vs. navigating to the printing's page (today; extra step).

## Deferred: images
Owner to choose. Recommendation: the import job writes ~10 KB WebP copies (via `sharp`) to Cloudflare R2 (free egress, 10 GB free); the storefront falls back to Scryfall URLs. Needs a Cloudflare account and R2 keys as secrets. Check Scryfall's image guidelines (no cropping of artist/copyright line).
