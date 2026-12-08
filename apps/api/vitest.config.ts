import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Each test boots an in-memory Postgres (PGlite): ~3s cold, longer when
    // the whole workspace runs its tests in parallel.
    testTimeout: 20_000,
  },
});
