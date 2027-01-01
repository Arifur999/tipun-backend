import type { UserStatus } from "../../../generated/prisma/client.js";
import type { Tx } from "../../lib/prisma.js";
import { shutOut } from "../../lib/trust.js";

/** For everyone of a business. Both ways, nothing they had open before works any more. */
export async function setStatus(tx: Tx, businessId: string, status: UserStatus) {
  const people = await tx.businessMember.findMany({ where: { businessId }, select: { userId: true } });
  const userIds = people.map(({ userId }) => userId);
  await tx.user.updateMany({ where: { id: { in: userIds } }, data: { status } });
  await shutOut(userIds, tx);
}
