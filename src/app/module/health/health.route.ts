import { Router } from "express";
import status from "http-status";
import { prisma } from "../../lib/prisma.js";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";

const router = Router();

/** For the uptime check: answers only when the database does too. */
router.get(
  "/",
  catchAsync(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    sendResponse(res, { httpStatus: status.OK, success: true, message: "Tipun API is healthy" });
  }),
);

export const HealthRoutes = router;
