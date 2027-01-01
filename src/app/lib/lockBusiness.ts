import type { Tx } from "./prisma.js";

/** Whatever else wants to change this customer, its money included, waits until the transaction is over. */
export const lockBusiness = (tx: Tx, businessId: string) => tx.$queryRaw`SELECT 1 FROM businesses WHERE id = ${businessId}::uuid FOR UPDATE`;
