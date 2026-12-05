# MTG Inventory Manager

A browser app for managing Magic: The Gathering singles inventory, Scryfall/TCGPlayer reference pricing, PHP catalog prices, sales, and profit/loss.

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
`ADMIN_EMAILS` to the admin email(s).
