import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import request from "supertest";
import { vi } from "vitest";
import app from "../app.js";
import { auth } from "../app/lib/auth.js";
import { calls } from "../app/lib/call.js";
import { mail } from "../app/lib/mail.js";
import { prisma } from "../app/lib/prisma.js";
import type { AccountLevel, Prisma } from "../generated/prisma/client.js";
import { sms } from "../app/lib/sms.js";
import type { Limit } from "../app/lib/throttle.js";
import { keyedHash } from "../app/utils/secrets.js";
import { env } from "../config/env.js";

export const PASSWORD = "rickshaw-mango-7-river";

/** Catches every message instead of sending it. */
export const smsSent = vi.spyOn(sms, "send").mockResolvedValue();
/** SMS of customers, such as campaigns */
export const delivered = vi.spyOn(sms, "deliver").mockResolvedValue({ state: "SENT", supplierRef: "test" });
/** Calls of customers. Nobody picks up, unless a test wants something else. */
export const called = vi.spyOn(calls, "place").mockResolvedValue({ state: "TAKEN", supplierRef: "test", end: { answered: false, seconds: 0, pressed: null } });
export const mailSent = vi.spyOn(mail, "send").mockResolvedValue();

const smsTo = (phone: string) => smsSent.mock.calls.filter(([to]) => to === phone).map(([, text]) => text);

export const lastSms = (phone: string) => smsTo(phone).at(-1) ?? "";
export const countSms = (phone: string) => smsTo(phone).length;
export const lastCode = (phone: string) => /\d{6}/.exec(lastSms(phone))?.[0] ?? "";
export const wrongCode = (right: string) => (right === "000000" ? "000001" : "000000");

/** The link in the last mail to this address, or null when it never got one of this kind. */
export function lastToken(email: string, page: "confirm-email" | "reset-password") {
  const texts = mailSent.mock.calls.filter(([message]) => message.to === email && message.text.includes(`/${page}#`)).map(([message]) => message.text);
  return new URLSearchParams(new URL(/http\S+/.exec(texts.at(-1) ?? "")?.[0] ?? "http://none").hash.slice(1)).get("token");
}

const digits = (count: number) => Array.from({ length: count }, () => randomInt(10)).join("");

/** A form with a number and email nobody used before. */
export function newForm() {
  const tail = digits(8);
  return {
    kind: "OWN_BUSINESS",
    businessName: "Nusrat Fashion",
    phone: `017${tail}`,
    email: `shop${tail}@example.com`,
    password: PASSWORD,
    acceptedTerms: true,
    language: "en",
  };
}

export const saved = (phone: string) => `+88${phone}`;

/** One browser behind our website: it has its own address and keeps the cookies it is given. */
export class Browser {
  readonly cookies = new Map<string, string>();

  constructor(readonly ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`) {}

  private async send(method: "get" | "post" | "put" | "delete", path: string, body?: object | Buffer, type = "application/json") {
    const call = request(app)[method](`/api/v1${path}`).set("x-web-key", env.WEB_APP_KEY).set("x-client-ip", this.ip);
    if (this.cookies.size > 0) call.set("Cookie", [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "));
    const response = body ? await call.set("Content-Type", type).send(body) : await call;
    for (const cookie of (response.headers["set-cookie"] as unknown as string[] | undefined) ?? []) {
      const [pair = "", ...attributes] = cookie.split(";");
      const [name = "", ...value] = pair.split("=");
      if (attributes.some((attribute) => /max-age=0$/i.test(attribute.trim()))) this.cookies.delete(name);
      else this.cookies.set(name, value.join("="));
    }
    return response;
  }

  /** The login pages */
  get = (path: string) => this.send("get", `/auth${path}`);
  post = (path: string, body?: object) => this.send("post", `/auth${path}`, body);
  /** The panel */
  read = (path: string) => this.send("get", path);
  write = (path: string, body: object = {}) => this.send("post", path, body);
  change = (path: string, body: object) => this.send("put", path, body);
  remove = (path: string) => this.send("delete", path);
  upload = (path: string, data: Buffer, type = "image/jpeg") => this.send("put", path, data, type);
  record = (name: string, sound: Buffer) => this.send("post", `/voices?name=${encodeURIComponent(name)}`, sound, "audio/wav");
}

/** Signs up a new customer all the way and gives back the logged-in browser. */
export async function signUp(form = newForm()) {
  const browser = new Browser();
  const started = await browser.post("/signup", form);
  const signupId: string = started.body.data.signupId;
  const finished = await browser.post("/signup/verify", { signupId, code: lastCode(saved(form.phone)) });
  if (finished.status !== 200) throw new Error(`Sign up failed: ${JSON.stringify(finished.body)}`);
  return { browser, form };
}

/** Hashing is slow on purpose, so all test customers share one hash of PASSWORD. */
let hashed: Promise<string> | undefined;
const passwordHash = () => (hashed ??= auth.$context.then(({ password }) => password.hash(PASSWORD)));

/**
 * A logged-in person put straight into the database. Tests that are not about signing up use this one:
 * hashing passwords is slow on purpose, and hundreds of them would make every test run slow too.
 */
async function newPerson({ appOn = false, ...more }: Partial<Prisma.UserCreateInput> & { appOn?: boolean }) {
  const { phone, email, businessName } = newForm();
  const token = randomBytes(24).toString("base64url");
  const id = randomUUID();
  const user = await prisma.user.create({
    data: {
      id,
      name: businessName,
      email,
      emailVerified: true,
      phone: saved(phone),
      accounts: { create: { accountId: id, providerId: "credential", password: await passwordHash() } },
      twoFactor: { create: { secret: "none", backupCodes: "", verified: appOn } },
      sessions: { create: { token, expiresAt: new Date(Date.now() + 86_400_000) } },
      ...more,
    },
    include: { memberships: true },
  });
  const browser = new Browser();
  const signature = createHmac("sha256", env.AUTH_SECRET).update(token).digest("base64");
  browser.cookies.set("tipun.session_token", encodeURIComponent(`${token}.${signature}`));
  return { browser, userId: user.id, businessId: user.memberships[0]?.businessId ?? "", phone: saved(phone), email };
}

/** All papers of this customer are checked already, unless a test wants another level. */
export const newCustomer = (kind: "OWN_BUSINESS" | "SOFTWARE_COMPANY" = "OWN_BUSINESS", level: AccountLevel = "FULL") =>
  newPerson({ memberships: { create: { role: "OWNER", maySend: true, business: { create: { name: "Nusrat Fashion", kind, level } } } } });

/** Someone the owner took into the team */
export const newStaff = (businessId: string, { maySend = false } = {}) =>
  newPerson({ name: "Rakib", memberships: { create: { role: "STAFF", maySend, business: { connect: { id: businessId } } } } });

/** A Super Admin with an authenticator app */
export const newAdmin = ({ appOn = true } = {}) => newPerson({ name: "Sadia", role: "SUPER_ADMIN", appOn });

/** Signs up and opens the link in the mail, so the email works for login and password links too. */
export async function signUpConfirmed(form = newForm()) {
  const { browser } = await signUp(form);
  const confirmed = await browser.post("/email/confirm", { token: lastToken(form.email, "confirm-email") });
  if (confirmed.status !== 200) throw new Error(`Confirming failed: ${JSON.stringify(confirmed.body)}`);
  return { browser, form };
}

/** Password and code, on a browser that has never been here. */
export async function logIn(phone: string, rememberDevice = false) {
  const browser = new Browser();
  await browser.post("/login", { identifier: phone, password: PASSWORD });
  const response = await browser.post("/login/verify", { code: lastCode(saved(phone)), rememberDevice });
  return { browser, response };
}

/** As if someone had already used up every try. */
export async function fillUp(limit: Limit, who: string) {
  const row = { count: limit.max, resetAt: new Date(Date.now() + limit.minutes * 60_000) };
  const key = `${limit.name}:${keyedHash(who)}`;
  await prisma.throttle.upsert({ where: { key }, create: { key, ...row }, update: row });
}

export const idOf = async (phone: string) => (await prisma.user.findUniqueOrThrow({ where: { phone: saved(phone) } })).id;
