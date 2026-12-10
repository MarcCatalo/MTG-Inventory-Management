import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import { CatalogRepository } from "../catalog/catalogRepository";
import { getCatalogVersion } from "../catalog/catalogVersion";
import { parseAdminEmails, type TokenVerifier } from "../http/auth";
import { addLot, card } from "./catalogTestHelpers";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";
import { createTestDatabase } from "./testDatabase";

const fakeVerifier: TokenVerifier = async (token) =>
  token === "admin-token" ? { email: "owner@example.com" } : null;

const IMMUTABLE = "public, s-maxage=31536000, immutable";

async function setup() {
  const db = await createTestDatabase();
  await new CatalogRepository(db).upsertMany([card("a1", "Alpha Card"), card("b2", "Beta Card")]);
  await addLot(db, "a1", { price: 10, qty: 3 });
  const app = createApp(
    db,
    {
      verifyToken: fakeVerifier,
      adminEmails: parseAdminEmails("owner@example.com"),
      cronSecret: "cron-secret",
    },
    { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
  );
  return { db, app };
}

describe("public catalog routes", () => {
  it("serves meta with a short shared cache and the version, without auth", async () => {
    const { db, app } = await setup();

    const response = await request(app).get("/api/catalog/meta");

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe(
      "public, s-maxage=30, stale-while-revalidate=300",
    );
    expect(response.body.version).toBe(await getCatalogVersion(db));
    expect(response.body.sets).toBeInstanceOf(Array);
  });

  it("serves a CatalogPage cached immutably when v is the current version", async () => {
    const { db, app } = await setup();
    const version = await getCatalogVersion(db);

    const response = await request(app).get(`/api/catalog?v=${version}`);

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe(IMMUTABLE);
    expect(response.body).toMatchObject({
      total: 1,
      page: 1,
      pageSize: 60,
      totalPages: 1,
      version,
    });
    expect(response.body.items).toHaveLength(1);
  });

  it("serves the same body with no-store for a stale, missing or non-integer v", async () => {
    const { db, app } = await setup();
    const version = await getCatalogVersion(db);
    const current = await request(app).get(`/api/catalog?v=${version}`);

    for (const suffix of [`?v=${version - 1}`, "", "?v=abc", `?v=${version}.5`]) {
      const response = await request(app).get(`/api/catalog${suffix}`);
      expect(response.status, suffix).toBe(200);
      expect(response.headers["cache-control"], suffix).toBe("no-store");
      expect(response.body, suffix).toEqual(current.body);
    }
  });

  it("reports totalPages 1 when nothing matches", async () => {
    const { db, app } = await setup();
    const version = await getCatalogVersion(db);

    const response = await request(app).get(`/api/catalog?v=${version}&q=zzzznomatch`);

    expect(response.body.total).toBe(0);
    expect(response.body.totalPages).toBe(1);
  });

  it("clamps page and rejects invalid query values with 400", async () => {
    const { app } = await setup();

    const low = await request(app).get("/api/catalog?page=-3");
    const high = await request(app).get("/api/catalog?page=999");
    expect(low.status).toBe(200);
    expect(low.body.page).toBe(1);
    expect(high.status).toBe(200);
    expect(high.body.page).toBe(200);

    for (const query of ["pageSize=500", "sort=bogus", "page=abc"]) {
      const response = await request(app).get(`/api/catalog?${query}`);
      expect(response.status, query).toBe(400);
      expect(typeof response.body.error, query).toBe("string");
      expect(response.body.error.length, query).toBeGreaterThan(0);
    }
  });

  it("serves card detail immutably for the current v and 404s unknown ids", async () => {
    const { db, app } = await setup();
    const version = await getCatalogVersion(db);

    const found = await request(app).get(`/api/catalog/cards/a1?v=${version}`);
    expect(found.status).toBe(200);
    expect(found.headers["cache-control"]).toBe(IMMUTABLE);
    expect(found.body.card.scryfallId).toBe("a1");
    expect(found.body.version).toBe(version);

    const stale = await request(app).get(`/api/catalog/cards/a1?v=${version - 1}`);
    expect(stale.status).toBe(200);
    expect(stale.headers["cache-control"]).toBe("no-store");

    const missing = await request(app).get(`/api/catalog/cards/nope?v=${version}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: "Card not found" });
  });
});
