import { Router } from "express";
import status from "http-status";
import { z } from "zod";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { webOnly } from "../../middleware/webOnly.js";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readFind, readPaging, readTab } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer } from "../auth/auth.interface.js";
import { SENT_TABS, SentService } from "./sent.service.js";

/** ?day=2027-01-31. Anything odd is every day. */
const readDay = z.iso.date().nullable().catch(null);

const list = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const look = { tab: readTab(req, SENT_TABS), find: readFind(req), day: readDay.parse(req.query.day) };
  const { sent, total } = await SentService.list(look, res.locals.me as Customer, paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "What you sent", data: sent, meta: metaOf(paging, total) });
});

const router = Router();

router.use(webOnly, checkCustomer);
router.get("/", list);

export const SentRoutes = router;
