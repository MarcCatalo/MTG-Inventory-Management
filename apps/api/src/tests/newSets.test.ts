import { describe, expect, it } from "vitest";
import {
  getImportedSetCodes,
  manilaToday,
  newSetCodes,
  releasedSetCodes,
  saveImportedSetCodes,
  type ScryfallSet,
} from "../catalog/newSets";
import { createTestDatabase } from "./testDatabase";

const set = (overrides: Partial<ScryfallSet>): ScryfallSet => ({
  code: "abc",
  set_type: "expansion",
  released_at: "2026-11-01",
  digital: false,
  card_count: 250,
  ...overrides,
});

describe("releasedSetCodes", () => {
  it("keeps released paper sets with cards and drops digital, empty, future, token and memorabilia sets", () => {
    const sets = [
      set({ code: "fdn" }),
      set({ code: "arena", digital: true }),
      set({ code: "empty", card_count: 0 }),
      set({ code: "soon", released_at: "2026-12-20" }),
      set({ code: "today", released_at: "2026-12-16" }),
      set({ code: "tfdn", set_type: "token" }),
      set({ code: "memo", set_type: "memorabilia" }),
      set({ code: "nodate", released_at: undefined }),
      set({ code: "ali" }),
    ];
    expect(releasedSetCodes(sets, "2026-12-16")).toEqual(["ali", "fdn", "today"]);
  });
});

describe("newSetCodes", () => {
  it("treats every set as new when nothing was stored yet", () => {
    expect(newSetCodes(["a", "b"], null)).toEqual(["a", "b"]);
  });

  it("returns nothing when the list is unchanged", () => {
    expect(newSetCodes(["a", "b"], ["b", "a"])).toEqual([]);
  });

  it("returns only the sets missing from the stored list", () => {
    expect(newSetCodes(["a", "b", "c"], ["a", "b"])).toEqual(["c"]);
  });
});

describe("manilaToday", () => {
  it("uses the Philippine date, which is a day ahead of UTC at 16:07 UTC", () => {
    expect(manilaToday(new Date("2026-12-15T16:07:00Z"))).toBe("2026-12-16");
    expect(manilaToday(new Date("2026-12-15T15:59:00Z"))).toBe("2026-12-15");
  });
});

describe("imported set codes setting", () => {
  it("is null until saved, then round-trips and can be overwritten", async () => {
    const db = await createTestDatabase();
    expect(await getImportedSetCodes(db)).toBeNull();
    await saveImportedSetCodes(db, ["a", "b"]);
    expect(await getImportedSetCodes(db)).toEqual(["a", "b"]);
    await saveImportedSetCodes(db, ["a", "b", "c"]);
    expect(await getImportedSetCodes(db)).toEqual(["a", "b", "c"]);
  });
});
