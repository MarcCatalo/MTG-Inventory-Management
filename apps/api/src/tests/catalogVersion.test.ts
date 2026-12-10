import request from "supertest";
import { describe, expect, it } from "vitest";
import type { CreateInventoryLotInput } from "@mtg-inventory/shared";
import { createApp } from "../app";
import { CatalogRepository } from "../catalog/catalogRepository";
import { getCatalogVersion } from "../catalog/catalogVersion";
import { toCatalogRow } from "../catalog/scryfallBulk";
import { parseAdminEmails, type TokenVerifier } from "../http/auth";
import { InventoryRepository } from "../repositories/inventoryRepository";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";
import { createTestDatabase } from "./testDatabase";

const fakeVerifier: TokenVerifier = async (token) =>
  token === "admin-token" ? { email: "owner@example.com" } : null;

const lotInput: CreateInventoryLotInput = {
  scryfallId: "scryfall-test",
  oracleId: null,
  tcgplayerId: null,
  cardName: "Counterspell",
  setCode: "mh2",
  setName: "Modern Horizons 2",
  collectorNumber: "267",
  rarity: "uncommon",
  colorIdentity: ["U"],
  imageUris: { small: "s.jpg", normal: "n.jpg", large: "l.jpg" },
  condition: "NM",
  foilType: "nonfoil",
  language: "en",
  qty: 5,
  buyPricePhpPerCopy: 100,
  purchaseDate: "2026-05-13",
  multiplier: 50,
  notes: null,
};

async function setup() {
  const db = await createTestDatabase();
  const lot = await new InventoryRepository(db).create({
    ...lotInput,
    scryfallId: "existing-lot",
  });
  const spare = await new InventoryRepository(db).create({
    ...lotInput,
    scryfallId: "spare-lot",
  });
  const app = createApp(
    db,
    {
      verifyToken: fakeVerifier,
      adminEmails: parseAdminEmails("owner@example.com"),
      cronSecret: "cron-secret",
    },
    { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
  );
  const auth = { Authorization: "Bearer admin-token" };
  return { db, app, auth, lotId: lot.id, spareId: spare.id };
}

describe("catalog version bump on writes", () => {
  it("creating a lot bumps the version and adds an inventory catalog row", async () => {
    const { db, app, auth } = await setup();
    const before = await getCatalogVersion(db);

    const response = await request(app).post("/api/inventory").set(auth).send(lotInput);

    expect(response.status).toBe(201);
    expect(await getCatalogVersion(db)).toBe(before + 1);
    const rows = await db.query<Record<string, unknown>>(
      "SELECT * FROM catalog_cards WHERE scryfall_id = 'scryfall-test'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "inventory",
      name: "Counterspell",
      name_search: "counterspell",
      set_code: "mh2",
      collector_number: "267",
      lang: "en",
      rarity: "uncommon",
      color_identity: ["U"],
      image_small: "s.jpg",
      image_normal: "n.jpg",
      image_large: "l.jpg",
    });
  });

  it("leaves an existing bulk catalog row unchanged on lot create", async () => {
    const { db, app, auth } = await setup();
    await new CatalogRepository(db).upsertMany([
      toCatalogRow({
        id: "scryfall-test",
        name: "Counterspell",
        set: "mh2",
        set_name: "Modern Horizons 2",
        collector_number: "267",
        lang: "en",
        rarity: "uncommon",
        cmc: 2,
      } as Parameters<typeof toCatalogRow>[0]),
    ]);

    const response = await request(app).post("/api/inventory").set(auth).send(lotInput);

    expect(response.status).toBe(201);
    const rows = await db.query<{ source: string; mana_value: number }>(
      "SELECT source, mana_value FROM catalog_cards WHERE scryfall_id = 'scryfall-test'",
    );
    expect(rows).toEqual([{ source: "scryfall_bulk", mana_value: 2 }]);
  });

  it("bumps by one for each admin write and cron job", async () => {
    const { db, app, auth, lotId, spareId } = await setup();
    const writes: Array<[string, () => request.Test]> = [
      [
        "PATCH inventory",
        () => request(app).patch(`/api/inventory/${lotId}`).set(auth).send({ qty: 4 }),
      ],
      [
        "POST sales",
        () =>
          request(app)
            .post("/api/sales")
            .set(auth)
            .send({
              sellDate: "2026-06-01",
              items: [
                { inventoryLotId: lotId, qtySold: 1, actualSellPricePhpPerCopy: 10 },
              ],
            }),
      ],
      [
        "PATCH settings",
        () => request(app).patch("/api/settings").set(auth).send({ theme: "dark" }),
      ],
      [
        "GET cron refresh-prices",
        () =>
          request(app)
            .get("/api/cron/refresh-prices")
            .set("Authorization", "Bearer cron-secret"),
      ],
      ["DELETE inventory", () => request(app).delete(`/api/inventory/${spareId}`).set(auth)],
    ];

    for (const [label, send] of writes) {
      const before = await getCatalogVersion(db);
      const response = await send();
      expect(response.status, label).toBeLessThan(400);
      expect(await getCatalogVersion(db), label).toBe(before + 1);
    }
  });

  it("does not bump on reads or failed writes", async () => {
    const { db, app, auth } = await setup();
    const before = await getCatalogVersion(db);

    const read = await request(app).get("/api/inventory").set(auth);
    const invalid = await request(app)
      .post("/api/inventory")
      .set(auth)
      .send({ cardName: "nope" });
    const unauthorizedCron = await request(app).get("/api/cron/refresh-prices");

    expect(read.status).toBe(200);
    expect(invalid.status).toBeGreaterThanOrEqual(400);
    expect(unauthorizedCron.status).toBe(401);
    expect(await getCatalogVersion(db)).toBe(before);
  });

  it("GET /api/catalog/meta returns the new version after a sale", async () => {
    const { app, auth, lotId } = await setup();
    const before = await request(app).get("/api/catalog/meta");

    const sale = await request(app)
      .post("/api/sales")
      .set(auth)
      .send({
        sellDate: "2026-06-01",
        items: [{ inventoryLotId: lotId, qtySold: 1, actualSellPricePhpPerCopy: 10 }],
      });
    const after = await request(app).get("/api/catalog/meta");

    expect(sale.status).toBe(201);
    expect(after.body.version).toBe(before.body.version + 1);
  });
});
