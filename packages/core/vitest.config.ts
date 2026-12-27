import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "core",
    include: ["test/**/*.test.ts"],
    // These boot a real core and spawn dozens of git processes, which a busy machine slows down several times over.
    testTimeout: 20_000,
    expect: { poll: { timeout: 10_000 } },
  },
});
