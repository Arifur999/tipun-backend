import { Router, type Response } from "express";
import status from "http-status";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { webOnly } from "../../middleware/webOnly.js";
import catchAsync from "../../shared/catchAsync.js";
import { readId } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Me } from "../auth/auth.interface.js";
import { NewsService } from "./news.service.js";

const meOf = (res: Response) => res.locals.me as Me;

const open = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Notices", data: await NewsService.open(meOf(res)) });
});

const close = catchAsync(async (req, res) => {
  await NewsService.close(readId(req), meOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Notice closed" });
});

const router = Router();

router.use(webOnly, checkCustomer);

router.get("/", open);
router.post("/:id/close", close);

export const NewsRoutes = router;
