import { Router, type Response } from "express";
import status from "http-status";
import { z } from "zod";
import { checkCustomer } from "../../middleware/checkCustomer.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { password } from "../account/account.validation.js";
import { mayOpen } from "./webhook.address.js";
import { WebhookService } from "./webhook.service.js";

const webhookBody = z.object({
  url: z
    .url()
    .max(500)
    .regex(/^\P{Cc}*$/u)
    .refine((url) => mayOpen(url)),
  password,
});

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const webhook = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your webhook", data: await WebhookService.get(customerOf(res)) });
});

const save = catchAsync(async (req, res) => {
  const data = await WebhookService.save(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Webhook saved", data });
});

const changeSecret = catchAsync(async (req, res) => {
  const data = await WebhookService.changeSecret(req.body.password, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "New secret", data });
});

const test = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Test sent", data: await WebhookService.test(customerOf(res)) });
});

const remove = catchAsync(async (_req, res) => {
  await WebhookService.remove(customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Webhook removed" });
});

const router = Router();

router.use(webOnly, checkCustomer);
router.get("/", webhook);
router.put("/", validateRequest(webhookBody), save);
router.delete("/", remove);
router.post("/secret", validateRequest(z.object({ password })), changeSecret);
router.post("/test", test);

export const WebhookRoutes = router;
