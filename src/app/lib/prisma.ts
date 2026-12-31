import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../../config/env.js";
import { PrismaClient } from "../../generated/prisma/client.js";

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

/** Many things at once may wait for a free connection. Two seconds, the usual patience, is too short for that. */
export const prisma = new PrismaClient({ adapter, transactionOptions: { maxWait: 10_000, timeout: 10_000 } });

/** The client inside prisma.$transaction */
export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
