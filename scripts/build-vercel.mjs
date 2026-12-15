// Builds the whole app into Vercel's Build Output API layout (.vercel/output):
//   static/            -> the Vite web app
//   functions/api.func -> the Express API bundled into one file, pinned to Singapore (sin1)
// Vercel deploys this folder as-is, so `node scripts/build-vercel.mjs` locally
// produces exactly what goes live.
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildRoutes } from "./vercelRoutes.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, ".vercel", "output");
const REGION = "sin1"; // Singapore, next to the Supabase ap-southeast-1 database
// Same fallback as apps/web/src/app/auth.ts; the CSP must allow whatever the SPA talks to.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://lfznbseqxevhaadjmdzy.supabase.co";
// Origin of the tile image copies on Cloudflare R2 (same host as R2_PUBLIC_BASE_URL), so the CSP
// lets the storefront load them. Unset: tiles keep using Scryfall's scans only.
const TILE_IMAGE_ORIGIN = process.env.TILE_IMAGE_ORIGIN ? new URL(process.env.TILE_IMAGE_ORIGIN).origin : null;

rmSync(out, { recursive: true, force: true });

// 1. Web app
execSync("pnpm --filter @mtg-inventory/web build", { cwd: root, stdio: "inherit" });
cpSync(join(root, "apps/web/dist"), join(out, "static"), { recursive: true });

// 2. API function
const funcDir = join(out, "functions", "api.func");
mkdirSync(funcDir, { recursive: true });
await build({
  entryPoints: [join(root, "apps/api/src/vercel.ts")],
  outfile: join(funcDir, "index.cjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  // pg optionally requires the native binding; it is never used.
  external: ["pg-native"],
  // Vercel's Node launcher expects the request handler as the module export.
  footer: { js: "module.exports = module.exports.default;" },
  logLevel: "info",
});
writeFileSync(
  join(funcDir, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs22.x",
      handler: "index.cjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      regions: [REGION],
      maxDuration: 60,
    },
    null,
    2,
  ),
);

// 3. Routing: /api/* -> function, SPA security headers, real files -> CDN, everything else -> SPA shell
writeFileSync(
  join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: buildRoutes(SUPABASE_URL, TILE_IMAGE_ORIGIN),
      // Daily price refresh at 21:00 UTC (~5am PH), after TCGCSV's ~20:00 UTC
      // update. Vercel sends "Authorization: Bearer $CRON_SECRET".
      crons: [{ path: "/api/cron/refresh-prices", schedule: "0 21 * * *" }],
    },
    null,
    2,
  ),
);

console.log(`\nVercel build output ready in ${out} (API region: ${REGION})`);
