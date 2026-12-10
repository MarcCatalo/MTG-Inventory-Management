# Security

The storefront catalog endpoints are public and heavily used, so the site is hardened as follows.

## What is protected, and how

| Area | Protection | Where |
| --- | --- | --- |
| Input limits | `q` at most 100 characters; each list filter (colors, rarity, finish, condition, format, set, type) at most 10 values; query string over 2,000 characters returns 414. Bad input returns 400, never 500. | `packages/shared/src/catalog.ts`, `apps/api/src/http/securityHeaders.ts` |
| Error responses | 500s return `{ "error": "Something went wrong" }` and log the real error server-side. Validation errors (zod) return 400 with the first issue message. `X-Powered-By` is disabled. | `apps/api/src/http/errorHandler.ts`, `apps/api/src/app.ts` |
| API headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` on every API response. | `apps/api/src/http/securityHeaders.ts` |
| SPA headers | Content-Security-Policy (self, Scryfall image hosts, the Supabase project URL), the three headers above, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Set in the Vercel build output because the CDN serves the SPA, not Express. | `scripts/vercelRoutes.mjs`, `scripts/build-vercel.mjs` |
| Admin access | Every write and admin read requires a signed-in admin token; cron jobs require `CRON_SECRET`. | `apps/api/src/http/auth.ts` |

The CSP `connect-src` uses `VITE_SUPABASE_URL` at build time, falling back to the URL hard-coded in `apps/web/src/app/auth.ts`. If the Supabase project changes, rebuild so the CSP follows.

## Rate limiting (owner action in the Vercel dashboard)

Rate limiting is configured in Vercel, not in code. In the project, open **Firewall** and **Configure**, then add two custom rules with **Rate Limit** as the action type.

1. Name: `Catalog rate limit`
   - Condition: Request Path **starts with** `/api/catalog`
   - Rate limit: **300 requests per 1 minute**, keyed by **IP**
   - Action: **Too Many Requests (429)**
2. Name: `API rate limit`
   - Condition: Request Path **starts with** `/api/` AND Request Path **does not start with** `/api/catalog`
   - Rate limit: **120 requests per 1 minute**, keyed by **IP**
   - Action: **Too Many Requests (429)**

Review and publish the changes after adding both rules.

## Deferred to the customer-accounts milestone

- Customer auth, sessions and CSRF protection
- Server-side price and stock re-verification at checkout
- Payments via a hosted provider
- Personal data and KYC storage, and Data Privacy Act (RA 10173) compliance
- Per-user rate limits
- Audit logs
