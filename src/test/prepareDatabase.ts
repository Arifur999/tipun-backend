import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import pg from "pg";
import { TEST_DATABASE_URL } from "./database.js";

const prismaCli = join(dirname(createRequire(import.meta.url).resolve("prisma/package.json")), "build/index.js");

/** Runs once before the tests: makes the test database when it is missing, brings its tables up to date and forgets old tries. */
export default async function prepareDatabase() {
  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  // The tests write whatever they like, so they must never reach a database with real data
  if (!/^\w+_test$/.test(name)) throw new Error(`The test database must have a name that ends in _test, not "${name}"`);

  url.pathname = "/postgres";
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
  await client.end();

  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, stdio: "pipe" });

  // Limits that count everybody together would fill up after a few runs
  const tests = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await tests.connect();
  await tests.query("DELETE FROM throttles");
  await tests.end();
}
