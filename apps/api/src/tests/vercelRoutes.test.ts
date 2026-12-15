import { describe, expect, it } from "vitest";
import { buildRoutes } from "../../../../scripts/vercelRoutes.mjs";

type Route = { src?: string; dest?: string; handle?: string; headers?: Record<string, string>; continue?: boolean };

const routes = buildRoutes("https://x.supabase.co") as Route[];
const headerRoute = routes.find((route) => route.headers && route.src?.includes("api"));
const filesystemIndex = routes.findIndex((route) => route.handle === "filesystem");

describe("buildRoutes", () => {
  it("adds an SPA header route with the CSP before the filesystem handler", () => {
    expect(headerRoute).toBeDefined();
    expect(headerRoute?.continue).toBe(true);
    expect(routes.indexOf(headerRoute!)).toBeLessThan(filesystemIndex);
    const csp = headerRoute?.headers?.["Content-Security-Policy"] ?? "";
    expect(csp).toContain("connect-src 'self' https://x.supabase.co");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(headerRoute?.headers).toMatchObject({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
  });

  it("allows images from the tile image host only when one is configured", () => {
    const imgSrc = (r: Route[]) =>
      r.find((route) => route.headers)?.headers?.["Content-Security-Policy"]?.split("; ").find((d) => d.startsWith("img-src"));
    expect(imgSrc(routes)).toBe("img-src 'self' data: https://cards.scryfall.io https://svgs.scryfall.io");
    expect(imgSrc(buildRoutes("https://x.supabase.co", "https://images.example.com") as Route[])).toBe(
      "img-src 'self' data: https://cards.scryfall.io https://svgs.scryfall.io https://images.example.com",
    );
  });

  it("does not match API paths", () => {
    const pattern = new RegExp(headerRoute!.src!);
    expect(pattern.test("/api/catalog")).toBe(false);
    expect(pattern.test("/customer")).toBe(true);
    expect(pattern.test("/")).toBe(true);
  });

  it("keeps the API route without a CSP", () => {
    const api = routes.find((route) => route.dest === "/api");
    expect(api?.headers).toBeUndefined();
    expect(routes.at(-1)).toEqual({ src: "^/.*$", dest: "/index.html" });
  });
});
