import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/database.js";

export default defineConfig({
  test: {
    // Files run next to each other, all in one database. The ones that turn a switch for everybody have to wait until the others are done.
    projects: [
      { extends: true, test: { name: "all", include: ["src/**/*.test.ts"], exclude: ["src/**/*.alone.test.ts"], sequence: { groupOrder: 0 } } },
      {
        extends: true,
        test: { name: "alone", include: ["src/**/*.alone.test.ts"], poolOptions: { forks: { singleFork: true } }, sequence: { groupOrder: 1 } },
      },
    ],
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
      CALL_SUPPLIER: "log",
      BANK_ACCOUNT: "Test Bank, account 123",
    },
  },
});
