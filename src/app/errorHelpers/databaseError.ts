import { Prisma } from "../../generated/prisma/client.js";

const isCode = (error: unknown, code: string) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;

/** The database already has a row with this value, in a column where it may stand only once */
export const isTaken = (error: unknown) => isCode(error, "P2002");

/** What the new row points at was deleted a moment ago */
export const isGone = (error: unknown) => isCode(error, "P2003");
