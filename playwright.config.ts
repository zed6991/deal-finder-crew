import { defineConfig } from "@playwright/test";

// The end-to-end tests run on their own port with made-up shops and an
// in-memory database, so they never touch data/deals.db or the network.
export default defineConfig({
  testDir: "e2e",
  outputDir: "e2e/test-results",
  reporter: "list",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:8100" },
  webServer: {
    command: "uv run python e2e/server.py",
    url: "http://127.0.0.1:8100/api/status",
    reuseExistingServer: false,
  },
});
