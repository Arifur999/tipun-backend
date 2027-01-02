import type { Router } from "express";
import { describe, expect, it } from "vitest";
import { type Browser, newAdmin, newCustomer, newStaff } from "../../../test/website.js";
import { ApiKeyRoutes } from "../apikey/apikey.route.js";
import { AreaRoutes } from "../area/area.route.js";
import { CampaignRoutes } from "../campaign/campaign.route.js";
import { ContactRoutes } from "../contacts/contacts.route.js";
import { KycRoutes } from "../kyc/kyc.route.js";
import { NewsRoutes } from "../news/news.route.js";
import { OverviewRoutes } from "../overview/overview.route.js";
import { SafetyRoutes } from "../safety/safety.route.js";
import { SentRoutes } from "../sent/sent.route.js";
import { VoiceRoutes } from "../voice/voice.route.js";
import { WalletRoutes } from "../wallet/wallet.route.js";
import { WebhookRoutes } from "../webhook/webhook.route.js";
import { TeamRoutes } from "./team.route.js";

/** Every address of the panel, read from the routers themselves */
const routers = {
  "/api-keys": ApiKeyRoutes,
  "/areas": AreaRoutes,
  "/campaigns": CampaignRoutes,
  "/contacts": ContactRoutes,
  "/kyc": KycRoutes,
  "/news": NewsRoutes,
  "/overview": OverviewRoutes,
  "/safety": SafetyRoutes,
  "/sent": SentRoutes,
  "/team": TeamRoutes,
  "/voices": VoiceRoutes,
  "/wallet": WalletRoutes,
  "/webhook": WebhookRoutes,
};
const addressesOf = (path: string, router: Router) =>
  router.stack.flatMap(({ route }) => (route ? route.stack.slice(0, 1).map(({ method }) => `${method} ${path}${route.path}`) : []));
const addresses = Object.entries(routers).flatMap(([path, router]) => addressesOf(path, router));

const OWNER_ONLY = [
  ...addressesOf("/api-keys", ApiKeyRoutes),
  ...addressesOf("/kyc", KycRoutes),
  ...addressesOf("/team", TeamRoutes),
  ...addressesOf("/webhook", WebhookRoutes),
  "post /safety/allow",
  "put /safety/limit",
  "get /wallet/payouts",
  "post /wallet/payouts",
  "put /wallet/low-balance",
];
const NEEDS_SEND = [
  "post /areas/",
  "post /areas/:id/accept",
  "post /areas/:id/cancel",
  "post /campaigns/:id/test",
  "post /campaigns/:id/start",
  "post /campaigns/:id/cancel",
  "post /voices/",
  "delete /voices/:id",
  "delete /contacts/lists/:id",
  "delete /contacts/stopped/:id",
];
/** Nothing here costs money, goes out or takes something away from the owner for good. A new address has to be put in one of the three lists. */
const FOR_ALL = [
  "get /areas/",
  "get /campaigns/",
  "post /campaigns/",
  "get /campaigns/:id",
  "put /campaigns/:id",
  "delete /campaigns/:id",
  // Pausing is for everyone. Letting it go on is not, see below.
  "post /campaigns/:id/move",
  "get /campaigns/:id/people",
  "get /campaigns/:id/everyone",
  ...addressesOf("/contacts", ContactRoutes).filter((address) => !NEEDS_SEND.includes(address)),
  "get /news/",
  "post /news/:id/close",
  "get /overview/",
  "get /safety/",
  "post /safety/stop",
  "get /safety/warning",
  "get /safety/activity",
  "get /sent/",
  "get /voices/",
  "get /voices/:id/sound",
  "get /wallet/",
  "get /wallet/entries",
  "get /wallet/recharges",
  "post /wallet/recharges",
  "get /wallet/recharges/:id",
  "post /wallet/recharges/:id/cancel",
  "post /wallet/recharges/:id/test",
];

async function codeOf(browser: Browser, address: string): Promise<string | undefined> {
  const [method, route = ""] = address.split(" ");
  const path = route.replace(/:\w+/g, "0192f0c1-2b3c-7d4e-8f50-123456789abc").replace(/\/$/, "");
  if (method === "get") return (await browser.read(path)).body?.code;
  if (method === "delete") return (await browser.remove(path)).body.code;
  return (await (method === "put" ? browser.change(path, {}) : browser.write(path))).body.code;
}

/** What each of these answers, one after the other, because stopping everything is one of them */
async function codesOf(browser: Browser, list: string[]) {
  const codes: (string | undefined)[] = [];
  for (const address of list) codes.push(await codeOf(browser, address));
  return codes;
}

describe("who of a team may do what", () => {
  it("has a place for every address of the panel", () => {
    expect([...addresses].sort()).toEqual([...OWNER_ONLY, ...NEEDS_SEND, ...FOR_ALL].sort());
  });

  it("keeps staff away from what is the owner's, and from sending without a yes", async () => {
    const { businessId } = await newCustomer();
    const [{ browser: writer }, { browser: sender }] = await Promise.all([newStaff(businessId), newStaff(businessId, { maySend: true })]);
    for (const { browser, maySend } of [
      { browser: writer, maySend: false },
      { browser: sender, maySend: true },
    ]) {
      expect(new Set(await codesOf(browser, OWNER_ONLY))).toEqual(new Set(["OWNER_ONLY"]));
      const sending = await codesOf(browser, NEEDS_SEND);
      if (maySend) expect(sending).not.toContain("MAY_NOT_SEND");
      else expect(new Set(sending)).toEqual(new Set(["MAY_NOT_SEND"]));
      const rest = await codesOf(browser, FOR_ALL);
      for (const code of ["OWNER_ONLY", "MAY_NOT_SEND", "NOT_ALLOWED", "NOT_LOGGED_IN"]) expect(rest).not.toContain(code);
    }
    expect((await sender.write("/account/close", { password: "x" })).body.code).toBe("OWNER_ONLY");
  });

  it("keeps a Super Admin out of every address, because they have no account of their own", async () => {
    const { browser } = await newAdmin();
    expect(new Set(await codesOf(browser, addresses))).toEqual(new Set(["NOT_ALLOWED"]));
  });
});
