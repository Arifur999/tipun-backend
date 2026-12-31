import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readPaging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { WatchService } from "../watch/watch.service.js";
import { SafetyService } from "./safety.service.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const get = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your safety settings", data: await SafetyService.get(customerOf(res)) });
});

const stop = catchAsync(async (_req, res) => {
  await SafetyService.stop(customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "All sending is stopped" });
});

const allow = catchAsync(async (req, res) => {
  await SafetyService.allow(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Sending goes on" });
});

const setLimit = catchAsync(async (req, res) => {
  await SafetyService.setLimit(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Limit saved" });
});

const activity = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { entries, total } = await SafetyService.activity(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "What happened in your account", data: entries, meta: metaOf(paging, total) });
});

const warning = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your warnings", data: await WatchService.mine(customerOf(res)) });
});

export const SafetyController = {
  get,
  stop,
  allow,
  setLimit,
  warning,
  activity,
};
