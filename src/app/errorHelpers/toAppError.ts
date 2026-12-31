import { z } from "zod";
import { Prisma } from "../../generated/prisma/client.js";
import AppError from "./AppError.js";

const statusOf = (error: unknown) => (typeof error === "object" && error !== null && "status" in error ? error.status : undefined);

/** Turns anything that was thrown into an error we can show. Unknown ones become "something went wrong", their details stay in our log. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof z.ZodError) return new AppError("VALIDATION_FAILED");
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return new AppError("ALREADY_EXISTS");
    if (error.code === "P2025") return new AppError("NOT_FOUND");
  }
  if (error instanceof Prisma.PrismaClientInitializationError) return new AppError("UNAVAILABLE");
  // Express could not read the body: broken JSON, too large, or an odd encoding
  const status = statusOf(error);
  if (typeof status === "number" && status >= 400 && status < 500) return new AppError("BAD_REQUEST");
  return new AppError("SOMETHING_WRONG");
}
