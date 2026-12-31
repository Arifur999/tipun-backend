import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

const good = { DATABASE_URL: "postgresql://x", AUTH_SECRET: "a".repeat(32), WEB_APP_KEY: "b".repeat(32), DATA_KEY: "c".repeat(32) };

describe("parseEnv", () => {
  it("fills in what is safe to leave out", () => {
    expect(parseEnv({ ...good, NODE_ENV: "development" })).toMatchObject({ PORT: 5000, PROXY_HOPS: 0, SMS_SUPPLIER: "log" });
  });

  it("refuses short or shared secrets", () => {
    expect(() => parseEnv({ ...good, AUTH_SECRET: "short" })).toThrow("AUTH_SECRET");
    expect(() => parseEnv({ ...good, WEB_APP_KEY: good.AUTH_SECRET })).toThrow("WEB_APP_KEY");
    expect(() => parseEnv({ ...good, DATA_KEY: good.AUTH_SECRET })).toThrow("DATA_KEY");
  });

  it("refuses to start production with codes going to the log", () => {
    expect(() => parseEnv({ ...good, NODE_ENV: "production", WEB_URL: "https://tipun.test" })).toThrow("SMS_SUPPLIER");
  });

  it("refuses to start production with payments anyone can make up", () => {
    expect(() => parseEnv({ ...good, NODE_ENV: "production", WEB_URL: "https://tipun.test" })).toThrow("PAYMENT_SUPPLIER");
  });

  it("refuses to start production with calls that reach nobody, but does without any", () => {
    const live = { ...good, NODE_ENV: "production", WEB_URL: "https://tipun.test" };
    expect(() => parseEnv({ ...live, CALL_SUPPLIER: "log" })).toThrow("CALL_SUPPLIER");
    expect(() => parseEnv(live)).not.toThrow("CALL_SUPPLIER");
  });

  it("refuses a production website without https", () => {
    expect(() => parseEnv({ ...good, NODE_ENV: "production", WEB_URL: "http://tipun.test" })).toThrow("WEB_URL");
  });

  it("treats a server that does not say what it is as production", () => {
    expect(() => parseEnv(good)).toThrow("production needs a real SMS and mail supplier");
  });
});
