import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["src/__tests__/setup.ts"],
    include: ["src/**/*.test.ts"],
    // Headroom for slower build machines (e.g. Vercel runs the tests before every deploy).
    testTimeout: 20_000,
  },
});
