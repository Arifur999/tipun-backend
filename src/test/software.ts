import request from "supertest";
import app from "../app.js";
import { giveMoney } from "./wallet.js";
import { newCustomer, PASSWORD } from "./website.js";

/** The software of a customer, which talks to /v1 with a key. The tests run on this computer, so that is its address. */
export class Software {
  constructor(readonly key: string) {}

  read = (path: string) => request(app).get(`/v1${path}`).set("Authorization", `Bearer ${this.key}`);
  send = (path: string, body: object | string, headers: Record<string, string> = {}) =>
    request(app)
      .post(`/v1${path}`)
      .set({ Authorization: `Bearer ${this.key}`, ...headers })
      .send(body);
}

export const HERE = "127.0.0.1";

/** A customer with money and one key. */
export async function newSoftware(
  kind: "LIVE" | "TEST" = "LIVE",
  { money = "100", ...form }: { money?: string; allowedIps?: string[]; dailyLimit?: number } = {},
) {
  const customer = await newCustomer("SOFTWARE_COMPANY");
  await giveMoney(customer.businessId, money);
  const made = await customer.browser.write("/api-keys", { kind, name: "Shop website", allowedIps: [HERE], dailyLimit: 300, password: PASSWORD, ...form });
  const { id, key } = made.body.data as { id: string; key: string };
  return { ...customer, keyId: id, software: new Software(key) };
}
