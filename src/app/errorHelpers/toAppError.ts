import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import AppError from "./AppError.js";

/** Express and Better Auth both write it as `statusCode`. In `status` Better Auth has a word. */
const statusOf = (error: unknown) => (typeof error === "object" && error !== null && "statusCode" in error ? error.statusCode : undefined);

/** Turns anything that was thrown into an error we can show. Unknown ones become "something went wrong", their details stay in our log. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError) return new AppError("VALIDATION_FAILED");
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return new AppError("ALREADY_EXISTS");
    if (error.code === "P2025") return new AppError("NOT_FOUND");
  }
  if (error instanceof Prisma.PrismaClientInitializationError) return new AppError("UNAVAILABLE");
  // Express could not read the body: broken JSON, too large, or an odd encoding. Or a refusal of Better Auth we have no words for.
  const status = statusOf(error);
  if (typeof status === "number" && status >= 400 && status < 500) return new AppError("BAD_REQUEST");
  return new AppError("SOMETHING_WRONG");
}
