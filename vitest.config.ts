import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@stream-jams/core/music-style-policy": fileURLToPath(new URL("./packages/core/src/music/style-policy.ts", import.meta.url)),
      "@stream-jams/core/videos": fileURLToPath(new URL("./packages/core/src/videos/contract.ts", import.meta.url)),
      "@stream-jams/core/runtime-profile-rules": fileURLToPath(new URL("./packages/core/src/node/runtime-profile-rules.ts", import.meta.url)),
      "@stream-jams/core/streamerbot-catalog": fileURLToPath(new URL("./packages/core/src/management/streamerbot-catalog.ts", import.meta.url)),
      "@stream-jams/core/event-bus": fileURLToPath(new URL("./packages/core/src/event-bus/schemas.ts", import.meta.url)),
      "@stream-jams/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url))
    }
  },
  test: {
    // Refuses a production-pointing environment and runs every test in the test profile.
    globalSetup: ["packages/test-support/src/vitest-global-setup.ts"],
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "node",
          include: ["packages/**/*.test.ts", "apps/server/**/*.test.ts", "apps/desktop/src/**/*.test.ts"],
          environment: "node",
          testTimeout: 10_000
        }
      },
      {
        extends: "./apps/web/vite.config.ts",
        test: {
          name: "web",
          include: ["apps/web/src/**/*.test.ts", "apps/web/src/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["apps/web/src/test-setup.ts"]
        }
      }
    ],
    coverage: {
      reporter: ["text", "html"]
    }
  }
});
