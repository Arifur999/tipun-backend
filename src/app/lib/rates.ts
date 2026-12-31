import { Prisma } from "../../generated/prisma/client.js";

/** What a customer pays, in taka. Draft prices: the owner still has to approve them, and the Super Admin panel will set them. */
export const RATES = {
  sms: new Prisma.Decimal("0.40"),
  callMinute: new Prisma.Decimal("0.60"),
};
