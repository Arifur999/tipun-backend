import { describe, expect, it } from "vitest";
import { Prisma } from "../../../generated/prisma/client.js";
import { idOf, signUp } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import { moveMoney } from "./wallet.money.js";

const taka = (amount: string) => new Prisma.Decimal(amount);

/** A business with this much money in it. */
async function businessWith(amount: string) {
  const { form } = await signUp();
  const { businessId } = await prisma.businessMember.findFirstOrThrow({ where: { userId: await idOf(form.phone) } });
  await prisma.$transaction((tx) => moveMoney(tx, { businessId, kind: "ADJUSTMENT", amount: taka(amount), reference: `test:${businessId}` }));
  return businessId;
}

const spend = (businessId: string, amount: string, reference: string) =>
  prisma.$transaction((tx) => moveMoney(tx, { businessId, kind: "SMS", amount: taka(amount).negated(), reference }));

const balanceOf = async (id: string) => (await prisma.business.findUniqueOrThrow({ where: { id } })).balance.toFixed(2);
const sumOfLines = async (businessId: string) =>
  (await prisma.walletEntry.aggregate({ where: { businessId }, _sum: { amount: true } }))._sum.amount?.toFixed(2);

describe("moveMoney", () => {
  it("never spends the same taka twice, however many ask at once", async () => {
    const id = await businessWith("100");
    const tries = await Promise.allSettled(Array.from({ length: 25 }, (_, n) => spend(id, "10", `sms:${id}:${n}`)));
    expect(tries.filter((result) => result.status === "fulfilled")).toHaveLength(10);
    expect(await balanceOf(id)).toBe("0.00");
    expect(await sumOfLines(id)).toBe("0.00");
  });

  it("counts paisa exactly", async () => {
    const id = await businessWith("1.00");
    for (const n of [1, 2]) await spend(id, "0.35", `sms:${id}:${n}`);
    expect(await balanceOf(id)).toBe("0.30");
    await expect(spend(id, "0.31", `sms:${id}:3`)).rejects.toMatchObject({ code: "NOT_ENOUGH_BALANCE" });
  });

  it("takes money once for one reference", async () => {
    const id = await businessWith("100");
    await spend(id, "10", `sms:${id}`);
    await expect(spend(id, "10", `sms:${id}`)).rejects.toMatchObject({ code: "P2002" });
    expect(await balanceOf(id)).toBe("90.00");
  });

  it("writes the balance after every change", async () => {
    const id = await businessWith("50");
    expect((await spend(id, "12.50", `sms:${id}`)).balanceAfter.toFixed(2)).toBe("37.50");
  });
});

describe("the database itself", () => {
  it("refuses a balance below zero", async () => {
    const id = await businessWith("5");
    await expect(prisma.business.update({ where: { id }, data: { balance: -1 } })).rejects.toThrow("businesses_balance_not_negative");
  });

  it("refuses to change or delete a line", async () => {
    const businessId = await businessWith("5");
    await expect(prisma.walletEntry.updateMany({ where: { businessId }, data: { amount: 500 } })).rejects.toThrow("only ever added");
    await expect(prisma.walletEntry.deleteMany({ where: { businessId } })).rejects.toThrow("only ever added");
  });
});
