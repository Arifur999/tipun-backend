import { describe, expect, it } from "vitest";
import { giveMoney, paidIn } from "../../../test/wallet.js";
import { lastSms, newCustomer, smsSent } from "../../../test/website.js";
import { backgroundDone } from "../../lib/background.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { SmsBusy } from "../../lib/sms.js";
import { LowBalance } from "./wallet.low.js";

const NOON = new Date("2027-01-10T12:00:00+06:00");
const NIGHT = new Date("2027-01-10T23:00:00+06:00");

async function tell(now = NOON) {
  await LowBalance.tell(now);
  await backgroundDone();
}
const setBalance = (id: string, balance: number) => prisma.business.update({ where: { id }, data: { balance } });

describe("a balance that runs low", () => {
  it("is told once by SMS in the daytime, and again only after there was enough", async () => {
    const { businessId, phone } = await newCustomer();
    const count = () => smsSent.mock.calls.filter(([to]) => to === phone).length;
    const before = count();
    // Everyone starts with nothing, which is no news
    await tell();
    expect(count()).toBe(before);
    await giveMoney(businessId, "500");
    await tell();
    await setBalance(businessId, 99);
    await tell(NIGHT);
    expect(count()).toBe(before);
    await tell();
    await tell();
    expect([count(), lastSms(phone)]).toEqual([before + 1, smsText.lowBalance("bn", "99.00")]);
    // Enough again for a moment only, between two looks
    await paidIn(businessId, 1);
    await setBalance(businessId, 50);
    await tell();
    expect(count()).toBe(before + 2);
  });

  it("is told later when the supplier was busy, and not again when it refused", async () => {
    const { businessId, phone } = await newCustomer();
    await giveMoney(businessId, "500");
    await tell();
    await setBalance(businessId, 20);
    const fail = (error: Error) =>
      smsSent.mockImplementation(async (to) => {
        if (to === phone) throw error;
      });
    fail(new SmsBusy());
    await tell();
    const tries = () => smsSent.mock.calls.filter(([to, text]) => to === phone && text === smsText.lowBalance("bn", "20.00")).length;
    expect(tries()).toBe(1);
    fail(new Error("Refused, or no answer in time"));
    await tell();
    smsSent.mockResolvedValue();
    await tell();
    expect(tries()).toBe(2);
  });

  it("follows what the customer chose, or stays quiet", async () => {
    const { browser, businessId, phone } = await newCustomer();
    const said = () => lastSms(phone);
    const first = said();
    const choose = (amount: unknown) => browser.change("/wallet/low-balance", { amount });
    expect((await browser.read("/wallet")).body.data.lowBalance).toBe("100.00");
    expect((await choose(0)).body.code).toBe("VALIDATION_FAILED");
    expect((await choose(1000)).status).toBe(200);
    expect((await browser.read("/wallet")).body.data.lowBalance).toBe("1000.00");
    // 1,000 is not below 1,000, and from there it falls for the first time
    await giveMoney(businessId, "1000");
    await tell();
    expect(said()).toBe(first);
    await setBalance(businessId, 999);
    await tell();
    expect(said()).toBe(smsText.lowBalance("bn", "999.00"));
    // Chosen while there is enough, and used up before the next look
    expect((await choose(500)).status).toBe(200);
    await setBalance(businessId, 400);
    await tell();
    expect(said()).toBe(smsText.lowBalance("bn", "400.00"));
    expect((await choose(null)).status).toBe(200);
    await setBalance(businessId, 5);
    await tell();
    expect(said()).toBe(smsText.lowBalance("bn", "400.00"));
  });
});
