import { Router } from "express";
import status from "http-status";
import { checkTeam } from "../../middleware/checkCustomer.js";
import { webOnly } from "../../middleware/webOnly.js";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer } from "../auth/auth.interface.js";
import { OverviewService } from "./overview.service.js";

const overview = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "How it goes", data: await OverviewService.get(res.locals.me as Customer) });
});

const router = Router();

router.use(webOnly, checkTeam);
router.get("/", overview);

export const OverviewRoutes = router;
