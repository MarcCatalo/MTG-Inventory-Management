import request from "supertest";
import { describe, expect, it } from "vitest";
import { catalogQuerySchema } from "@mtg-inventory/shared";
import { createApp } from "../app";
import { parseAdminEmails, type TokenVerifier } from "../http/auth";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";
import { createTestDatabase } from "./testDatabase";

const fakeVerifier: TokenVerifier = async (token) =>
  token === "admin-token" ? { email: "owner@example.com" } : null;
const auth = { Authorization: "Bearer admin-token" };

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
    notes: null,
  });
  const app = createApp(
    db,
    { verifyToken: fakeVerifier, adminEmails: parseAdminEmails("owner@example.com"), cronSecret: "cron-secret" },
    { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
  );
  return { app, lotId: lot.id };
}

describe("business-rule errors reach the admin with their message", () => {
  it("answers 409 with the reason when a sale exceeds stock", async () => {
    const { app, lotId } = await setup();
    const response = await request(app)
      .post("/api/sales")
      .set(auth)
      .send({ sellDate: "2026-06-01", items: [{ inventoryLotId: lotId, qtySold: 3, actualSellPricePhpPerCopy: 150 }] });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: "Cannot sell 3; only 2 available" });
  });

  it("answers 404 with the reason for an unknown lot", async () => {
    const { app } = await setup();
    const response = await request(app).get("/api/inventory/99999").set(auth);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: "Inventory lot 99999 was not found" });
  });

  it("does not cache a card-not-found answer", async () => {
    const { app } = await setup();
    const response = await request(app).get("/api/catalog/cards/no-such-card");

    expect(response.status).toBe(404);
    expect(response.headers["cache-control"]).toBe("no-store");
  });
});

describe("catalog query parsing", () => {
  it("treats an empty price filter as unset, not as 0", () => {
    const query = catalogQuerySchema.parse({ minPrice: "", maxPrice: "" });
    expect(query.minPrice).toBeUndefined();
    expect(query.maxPrice).toBeUndefined();
  });

  it("defaults to 35 cards per page and accepts exactly 10 values in a list filter", () => {
    expect(catalogQuerySchema.parse({}).pageSize).toBe(35);
    expect(catalogQuerySchema.safeParse({ set: Array.from({ length: 10 }, (_, i) => `s${i}`) }).success).toBe(true);
  });
});
