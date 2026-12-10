import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { TokenVerifier } from "../http/auth";
import { parseAdminEmails } from "../http/auth";
import { CatalogRepository } from "../catalog/catalogRepository";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { createTestDatabase } from "./testDatabase";
import { card } from "./catalogTestHelpers";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";

const tokens: Record<string, string> = {
  "admin-token": "Owner@Example.com",
  "stranger-token": "someone@example.com",
};

const fakeVerifier: TokenVerifier = async (token) =>
  tokens[token] ? { email: tokens[token] } : null;

async function setup() {
  const db = await createTestDatabase();
  const lot = await new InventoryRepository(db).create({
    scryfallId: "scryfall-test",
    oracleId: null,
    tcgplayerId: null,
    cardName: "Counterspell",
    setCode: "mh2",
    setName: "Modern Horizons 2",
    collectorNumber: "267",
    rarity: "uncommon",
    colorIdentity: ["U"],
    imageUris: null,
    condition: "NM",
    foilType: "nonfoil",
    language: "en",
    qty: 2,
    buyPricePhpPerCopy: 100,
    purchaseDate: "2026-05-13",
    multiplier: 50,
    notes: "private note",
  });
  await new CatalogRepository(db).upsertMany([card("scryfall-test", "Counterspell")]);
  await db.query("UPDATE inventory_lots SET suggested_price_php = 100 WHERE id = $1", [lot.id]);

  return createApp(
    db,
    {
      verifyToken: fakeVerifier,
      adminEmails: parseAdminEmails(" owner@example.com "),
      cronSecret: "cron-secret",
    },
    { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
  );
}

describe("admin authentication", () => {
  it("rejects admin endpoints without a token", async () => {
    const app = await setup();
    const response = await request(app).get("/api/inventory");
    expect(response.status).toBe(401);
  });

  it("rejects invalid tokens", async () => {
    const app = await setup();
    const response = await request(app)
      .get("/api/sales")
      .set("Authorization", "Bearer forged");
    expect(response.status).toBe(401);
  });

  it("rejects signed-in users who are not on the admin list", async () => {
    const app = await setup();
    const response = await request(app)
      .get("/api/settings")
      .set("Authorization", "Bearer stranger-token");
    expect(response.status).toBe(403);
  });

  it("allows admins, matching email case-insensitively", async () => {
    const app = await setup();
    const response = await request(app)
      .get("/api/inventory")
      .set("Authorization", "Bearer admin-token");
    expect(response.status).toBe(200);
    expect(response.body.lots[0].buyPricePhpPerCopy).toBe(100);
  });

  it("denies everyone when ADMIN_EMAILS is empty", async () => {
    const db = await createTestDatabase();
    const app = createApp(db, { verifyToken: fakeVerifier, adminEmails: parseAdminEmails("") });
    const response = await request(app)
      .get("/api/inventory")
      .set("Authorization", "Bearer admin-token");
    expect(response.status).toBe(403);
  });
});

describe("public catalog", () => {
  it("is readable without signing in and hides cost data", async () => {
    const app = await setup();
    const response = await request(app).get("/api/catalog");

    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0]).toMatchObject({ name: "Counterspell" });
    const serialized = JSON.stringify(response.body);
    for (const hidden of ["buyPricePhpPerCopy", "multiplier", "notes", "marketPriceUsd"]) {
      expect(serialized).not.toContain(hidden);
    }
  });

  it("keeps health public", async () => {
    const app = await setup();
    expect((await request(app).get("/api/health")).status).toBe(200);
  });
});

describe("scheduled price refresh", () => {
  it("refuses calls without the cron secret", async () => {
    const app = await setup();
    expect((await request(app).get("/api/cron/refresh-prices")).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/cron/refresh-prices")
          .set("Authorization", "Bearer admin-token")
      ).status,
    ).toBe(401);
  });

  it("refuses everything when no cron secret is configured", async () => {
    const db = await createTestDatabase();
    const app = createApp(
      db,
      { verifyToken: fakeVerifier, adminEmails: parseAdminEmails("owner@example.com") },
      { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
    );
    const response = await request(app)
      .get("/api/cron/refresh-prices")
      .set("Authorization", "Bearer undefined");
    expect(response.status).toBe(401);
  });

  it("refreshes prices with the cron secret", async () => {
    const app = await setup();
    const response = await request(app)
      .get("/api/cron/refresh-prices")
      .set("Authorization", "Bearer cron-secret");

    expect(response.status).toBe(200);
    // The seeded Counterspell has no TCGplayer id and isn't in the fixture.
    expect(response.body).toMatchObject({ refreshed: 1, priced: 0, unmatched: 1 });
  });
});
