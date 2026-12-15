// Pure builder for the routes in .vercel/output/config.json (no side effects on import).

/** imageOrigin: where our own tile copies are served from (Cloudflare R2), if set. */
export function buildContentSecurityPolicy(supabaseUrl, imageOrigin = null) {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: https://cards.scryfall.io https://svgs.scryfall.io${imageOrigin ? ` ${imageOrigin}` : ""}`,
    `connect-src 'self' ${supabaseUrl}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/** /api/* -> function; SPA responses get security headers; real files -> CDN; rest -> SPA shell. */
export function buildRoutes(supabaseUrl, imageOrigin = null) {
  return [
    { src: "^/api(?:/.*)?$", dest: "/api" },
    {
      src: "^/(?!api(?:/|$)).*",
      headers: {
        "Content-Security-Policy": buildContentSecurityPolicy(supabaseUrl, imageOrigin),
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "X-Frame-Options": "DENY",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      },
      continue: true,
    },
    { handle: "filesystem" },
    { src: "^/.*$", dest: "/index.html" },
  ];
}
