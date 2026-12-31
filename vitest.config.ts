import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/database.js";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Real sign ups hash passwords, which a busy computer needs a while for
    testTimeout: 20_000,
    globalSetup: "src/test/prepareDatabase.ts",
    env: {
      NODE_ENV: "test",
      DATABASE_URL: TEST_DATABASE_URL,
      WEB_URL: "http://localhost:3000",
      AUTH_SECRET: "only-for-tests-auth-secret-000000000",
      WEB_APP_KEY: "only-for-tests-web-app-key-111111111",
      DATA_KEY: "only-for-tests-data-key-222222222222",
      BANK_ACCOUNT: "Test Bank, account 123",
    },
  },
});
