import { Prisma } from "../../../generated/prisma/client.js";
import { dhakaDay } from "../../lib/daytime.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { moveMoney } from "./wallet.money.js";

const NOTHING = new Prisma.Decimal(0);

/** The month it is in Bangladesh, such as 2027-01 */
const thisMonth = () => dhakaDay().slice(0, 7);

/**
 * Takes the monthly fee we agreed on with a customer, together with the first SMS or call of a month, and says how much it was.
 * So a month with nothing sent costs nothing. Every month is marked, also without a fee: one that is agreed on later starts with the next month.
 * The mark only moves forward. A server whose clock is still in the old month would take a second fee otherwise.
 */
export async function takeFee(tx: Tx, businessId: string) {
  const month = thisMonth();
  const [business] = await tx.business.updateManyAndReturn({
    where: { id: businessId, OR: [{ feeMonth: null }, { feeMonth: { lt: month } }] },
    data: { feeMonth: month },
    select: { monthFee: true },
  });
  if (!business?.monthFee) return NOTHING;
  await moveMoney(tx, { businessId, kind: "FEE", amount: business.monthFee.negated(), reference: `fee:${businessId}:${month}` });
  return business.monthFee;
}

/** The fee of this customer, and how much of it the next SMS or call takes along. */
export async function feeOf(businessId: string) {
  const { monthFee, feeMonth } = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { monthFee: true, feeMonth: true } });
  const isTaken = feeMonth !== null && feeMonth >= thisMonth();
  return { monthFee, due: isTaken ? NOTHING : (monthFee ?? NOTHING) };
}
