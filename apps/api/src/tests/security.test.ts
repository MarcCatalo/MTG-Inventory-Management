import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApp } from "../app";
import type { Db } from "../db/connection";
import { errorHandler } from "../http/errorHandler";
import { parseAdminEmails } from "../http/auth";
import { createTestDatabase } from "./testDatabase";
import { FakeIdLookup, FakeTcgcsv } from "./fakeTcgcsv";

const auth = {
  verifyToken: async () => null,
  adminEmails: parseAdminEmails("owner@example.com"),
};

async function setup(db?: Db) {
  return createApp(db ?? (await createTestDatabase()), auth, {
    tcgcsv: new FakeTcgcsv(),
    idLookup: new FakeIdLookup(),
  });
}

afterEach(() => vi.restoreAllMocks());

describe("security headers", () => {
  it("sets the hardening headers and hides X-Powered-By", async () => {
    const response = await request(await setup()).get("/api/health");

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("input limits", () => {
  it("rejects a q longer than 100 characters with 400", async () => {
    const response = await request(await setup()).get(`/api/catalog?q=${"a".repeat(101)}`);
    expect(response.status).toBe(400);
    expect(typeof response.body.error).toBe("string");
  });

  it("rejects more than 10 values in a list filter with 400", async () => {
    const colors = "W,U,B,R,G,W,U,B,R,G,W";
    const response = await request(await setup()).get(`/api/catalog?colors=${colors}`);
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/10/);
  });

  it("rejects a query string over 2,000 characters with 414", async () => {
    const response = await request(await setup()).get(`/api/catalog?q=${"a".repeat(2100)}`);
    expect(response.status).toBe(414);
    expect(response.body).toEqual({ error: "Query string too long" });
  });
});

describe("error responses", () => {
  it("returns a generic 500 and logs the real error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failingDb: Db = {
      query: async () => {
        throw new Error("relation catalog_cards does not exist");
      },
      transaction: async () => {
        throw new Error("unused");
      },
    };

    const response = await request(await setup(failingDb)).get("/api/catalog/meta");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: "Something went wrong" });
    expect(log).toHaveBeenCalled();
  });

  it("maps zod errors to 400 with the first issue message", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = z.object({ n: z.number() }).safeParse({ n: "x" });
    const status = vi.fn().mockReturnThis();
    const json = vi.fn();

    errorHandler(result.error, {} as never, { status, json } as never, vi.fn());

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({ error: result.error!.issues[0]!.message });
  });

  it("answers a malformed JSON body with a safe 400 and does not log it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await request(await setup())
      .post("/api/inventory")
      .set("Content-Type", "application/json")
      .send("{bad");
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Invalid request body" });
    expect(log).not.toHaveBeenCalled();
  });

  it("answers an oversized JSON body with 413 and does not log it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await request(await setup())
      .post("/api/inventory")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ notes: "a".repeat(200_000) }));
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: "Payload too large" });
    expect(log).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid admin body instead of leaking a 500", async () => {
    const app = createApp(
      await createTestDatabase(),
      { ...auth, verifyToken: async () => ({ email: "owner@example.com" }) },
      { tcgcsv: new FakeTcgcsv(), idLookup: new FakeIdLookup() },
    );
    const response = await request(app)
      .post("/api/inventory")
      .set("Authorization", "Bearer t")
      .send({ cardName: "nope" });
    expect(response.status).toBe(400);
  });
});

describe("regression guards", () => {
  it("still requires a token on admin routes", async () => {
    const response = await request(await setup()).get("/api/inventory");
    expect(response.status).toBe(401);
  });
});
