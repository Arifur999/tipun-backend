import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { KycService } from "./kyc.service.js";
import { KycValidation } from "./kyc.validation.js";

const customerOf = (res: Response) => res.locals.me as Customer;

const get = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your papers", data: await KycService.get(customerOf(res)) });
});

const saveFile = catchAsync(async (req, res) => {
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  await KycService.saveFile({ ...KycValidation.file.parse(req.params), data }, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "File saved" });
});

const submit = catchAsync(async (req, res) => {
  const { step } = KycValidation.step.parse(req.params);
  await KycService.submit(step, KycValidation[step].parse(req.body), customerOf(res), res.locals.visitor as Visitor);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "We will look at your papers" });
});

const takeBack = catchAsync(async (req, res) => {
  await KycService.takeBack(KycValidation.step.parse(req.params).step, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "You can change your papers" });
});

export const KycController = { get, saveFile, submit, takeBack };
