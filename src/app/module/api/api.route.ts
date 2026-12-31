import express, { Router, type Request, type Response } from "express";
import status from "http-status";
import { countTry } from "../../lib/throttle.js";
import { checkKey, type Caller } from "../../middleware/checkKey.js";
import notFound from "../../middleware/notFound.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import catchAsync from "../../shared/catchAsync.js";
import { apiErrorHandler } from "./api.errors.js";
import { API_LIMITS, countedAs } from "./api.limits.js";
import { ApiCallService } from "./api.calls.js";
import { ApiOtpService } from "./api.otp.js";
import { ApiSmsService } from "./api.sms.js";
import { ApiValidation } from "./api.validation.js";

const callerOf = (res: Response) => res.locals.caller as Caller;

const limit = catchAsync(async (req, res, next) => {
  const caller = callerOf(res);
  await countTry(API_LIMITS.requests, countedAs(caller));
  if (caller.isTest && req.method === "POST") await countTry(API_LIMITS.testsPerDay, countedAs(caller));
  next();
});

const onceKeyOf = (req: Request) => ApiValidation.onceKey.parse({ "Idempotency-Key": req.get("idempotency-key") ?? null })["Idempotency-Key"];

const sendSms = catchAsync(async (req, res) => {
  res.status(status.CREATED).json(await ApiSmsService.send(req.body, onceKeyOf(req), callerOf(res)));
});

const sms = catchAsync(async (req, res) => {
  res.json(await ApiSmsService.get(String(req.params.id), callerOf(res)));
});

const makeCall = catchAsync(async (req, res) => {
  res.status(status.CREATED).json(await ApiCallService.make(req.body, onceKeyOf(req), callerOf(res)));
});

const call = catchAsync(async (req, res) => {
  res.json(await ApiCallService.get(String(req.params.id), callerOf(res)));
});

const sendOtp = catchAsync(async (req, res) => {
  res.status(status.CREATED).json(await ApiOtpService.start(req.body, callerOf(res)));
});

const verifyOtp = catchAsync(async (req, res) => {
  res.json(await ApiOtpService.verify(req.body, callerOf(res)));
});

const balance = catchAsync(async (_req, res) => {
  res.json(await ApiSmsService.balance(callerOf(res)));
});

const router = Router();

// The key comes first: a stranger's body is not even read
router.use(checkKey, limit, express.json({ limit: "20kb" }));
router.post("/sms", validateRequest(ApiValidation.sms), sendSms);
router.get("/sms/:id", sms);
router.post("/calls", validateRequest(ApiValidation.call), makeCall);
router.get("/calls/:id", call);
router.post("/otp", validateRequest(ApiValidation.otp), sendOtp);
router.post("/otp/verify", validateRequest(ApiValidation.verify), verifyOtp);
router.get("/balance", balance);
router.use(notFound);
router.use(apiErrorHandler);

/** What the software of customers talks to. It answers in plain JSON, without the envelope our website gets. */
export const PublicApiRoutes = router;
