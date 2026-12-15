# MTG Inventory Manager

A browser app for managing Magic: The Gathering singles inventory, TCGplayer listed-median pricing per print, PHP catalog prices, sales, and profit/loss.

## Project Shape

- `apps/web`: React + Vite browser UI
- `apps/api`: Express API backed by Supabase Postgres (Singapore, `ap-southeast-1`)
- `packages/shared`: shared types, schemas, constants, and pricing rules
- `docs/superpowers`: approved design spec and implementation plans

## Development

Use `pnpm.cmd` in PowerShell on this machine because PowerShell script execution blocks the `pnpm.ps1` shim.

```powershell
pnpm.cmd install
pnpm.cmd dev
pnpm.cmd test
pnpm.cmd build
```

## Database (Supabase)

Data lives in the Supabase project **MTG-Inventory-Manager** (`lfznbseqxevhaadjmdzy`), region `ap-southeast-1` (Singapore).
The schema is in `apps/api/src/db/schema.sql`. Row Level Security is on with no policies, so only the API's direct
Postgres connection can read or write; Supabase's public REST API cannot.

For local development, copy `apps/api/.env.example` to `apps/api/.env` and paste the **Transaction pooler**
connection string from Supabase (Connect button) with your database password.

Tests use an in-memory Postgres (PGlite), so they don't need a database connection.

## Admin sign-in (Supabase Auth)

- `/customer/...` (the storefront) is public. It reads `GET /api/catalog`, which returns only
  customer-safe fields (no buy price, multiplier, market data, or notes).
- Every other `/api/*` route requires a Supabase Auth access token **and** an email listed in
  `ADMIN_EMAILS` (comma-separated). An empty or missing `ADMIN_EMAILS` locks everyone out.
- Create admin accounts in Supabase: **Authentication → Users → Add user** (tick auto-confirm).
- Turn off public sign-ups in **Authentication → Sign In / Providers** so strangers can't create accounts.
  The allowlist already blocks them from the API, but there's no reason to let them register.

## Deploying to Vercel

`node scripts/build-vercel.mjs` builds the web app and bundles the API into `.vercel/output`
(Vercel Build Output API). The API function is pinned to `sin1` (Singapore) next to the database.

In the Vercel project: import this GitHub repo, keep the root directory as the repo root, and set the
`DATABASE_URL` environment variable to the Supabase transaction pooler connection string and
`ADMIN_EMAILS` to the admin email(s). Also set `CRON_SECRET` to a long random string: the build
registers a daily cron (21:00 UTC, about 5am PH) that calls `/api/cron/refresh-prices` with it.

## Card images (Cloudflare R2)

Storefront tiles load small WebP copies (336 px wide) of Scryfall's scans from our own Cloudflare R2
bucket, and fall back to Scryfall's scans for cards that don't have a copy yet. The
**Catalog tile images** GitHub workflow makes the copies after each nightly catalog import:
stocked cards first, then newest releases, up to 20,000 a night.

One-time setup:
1. In Cloudflare, create an R2 bucket (e.g. `riftgate-images`) and give it a public address:
   a custom domain such as `images.<your domain>` (recommended), or the bucket's `r2.dev`
   address (Cloudflare rate-limits that one, so it suits testing only).
2. Create an R2 API token with **Object Read & Write** on that bucket.
3. In GitHub (Settings -> Secrets and variables -> Actions) add `R2_ACCOUNT_ID`,
   `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` and `R2_PUBLIC_BASE_URL`
   (the public address from step 1).
4. In Vercel (Project -> Settings -> Environment Variables) add `TILE_IMAGE_ORIGIN` with the
   same public address and redeploy, so the site's security policy allows those images.
5. Run **Catalog tile images** once from the Actions tab, or wait for the nightly run.

## Pricing

- Card data (search, prints, images, TCGplayer product ids) comes from Scryfall.
- Prices come from TCGplayer via [TCGCSV](https://tcgcsv.com), which republishes TCGplayer's prices
  once a day (~20:00 UTC). Each lot is tied to one TCGplayer product, so every print and finish
  (regular, extended art, retro frame, foil, foil etched) is priced on its own.
- Selling price = listed median (TCGCSV `midPrice`) x condition % (Settings) x multiplier, rounded to
  the nearest PHP 10. Market price is stored and shown for reference; it is used only when a print
  has no listed median.
- Matching: `exact` when Scryfall gives the TCGplayer id; `approximate` when matched by name within the
  set (e.g. The List); `unmatched` lots stay unpriced until linked from the inventory table.
- TCGCSV has one price per print, not per condition or language.
