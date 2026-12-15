# Tile images on Cloudflare R2 — Design (short)

Date: 2026-12-15 · Status: approved in conversation (owner chose R2)
Builds on: `2026-12-15-riftgate-daily-import-printing-tiles-design.md` (on `feat/riftgate-rename`)

## Why
Tiles load straight from Scryfall's image server: median 1.6 s in production, 1 in 10 over 3 s. On high-density screens the browser picks Scryfall's 488 px "normal" JPEG for a ~170 px tile.

## Approaches
- **WebP copies on Cloudflare R2, made by a nightly job — chosen.** Free egress, 10 GB free storage (~99k × ~15 KB ≈ 1.5 GB), each image processed once.
- wsrv.nl image proxy: just a URL change, but no service guarantee.
- Per-image resizing services (Vercel, Cloudflare Images, ImageKit, Cloudinary): monthly caps far below 99k cards.
- Supabase Storage transforms: needs the paid plan.

## Design
- Script `catalog:tiles` (workflow "Catalog tile images": after each "Catalog import" run, and by hand). It downloads `image_normal`, resizes it to a 336 px WebP (quality 72, `sharp`) and uploads it to R2 as `tiles/<scryfall id>-<sha1(scan url)[0:10]>.webp`, cached for a year as immutable.
- Order: stocked cards first, then newest releases. Up to 20,000 per run, 6 downloads at once, so the ~99k backfill takes about five nights. A failed card is logged and retried next run.
- DB: `catalog_cards.image_tile` and `image_tile_source` (the scan URL the copy was made from). The API returns `imageTile` only while `image_tile_source = image_normal`, so a re-scanned card falls back to Scryfall until its new copy exists. The job bumps the catalog version when it saves any copies.
- Storefront: tiles, printing tiles and the add-to-cart dialog add the copy to `srcset` as `336w` and use it as the fallback `src`. The detail page keeps Scryfall's larger scan.
- CSP: `img-src` adds `TILE_IMAGE_ORIGIN` (a Vercel env var) at build time; unset, nothing changes.
- `sharp` and the S3 client are API dev dependencies, used only by the script; the Vercel function bundle never imports them.

## Rollout order
1. Add the two columns to the live database (`schema.sql` is the migration, `ADD COLUMN IF NOT EXISTS`). This must happen **before** this code deploys, because the API reads `image_tile`.
2. Owner sets up the R2 bucket, public address and API token, plus the GitHub secrets and the Vercel `TILE_IMAGE_ORIGIN`.
3. Merge and deploy, then run the workflow once.
