import { Router } from "express";
import status from "http-status";
import { prisma } from "../../lib/prisma.js";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";

const router = Router();

const FRESH = 5_000;
let goodAt = 0;

/** For the uptime check: answers only when the database does too. Anyone can ask, so the database hears it at most every few seconds. */
router.get(
  "/",
  catchAsync(async (_req, res) => {
    if (Date.now() - goodAt > FRESH) {
      await prisma.$queryRaw`SELECT 1`;
      goodAt = Date.now();
    }
    sendResponse(res, { httpStatus: status.OK, success: true, message: "Tipun API is healthy" });
  }),
);

export const HealthRoutes = router;
