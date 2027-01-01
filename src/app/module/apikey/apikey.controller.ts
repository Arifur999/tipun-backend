import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { readId } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { KeyReportService } from "./apikey.report.js";
import { ApiKeyService } from "./apikey.service.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const keys = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your API keys", data: await ApiKeyService.all(customerOf(res)) });
});

const key = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your API key", data: await ApiKeyService.get(readId(req), customerOf(res)) });
});

const report = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "What this key did", data: await KeyReportService.get(readId(req), customerOf(res)) });
});

const create = catchAsync(async (req, res) => {
  const data = await ApiKeyService.create(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "Copy the key now, it is never shown again", data });
});

const change = catchAsync(async (req, res) => {
  await ApiKeyService.change(readId(req), req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Key changed" });
});

const turn = catchAsync(async (req, res) => {
  await ApiKeyService.turn(readId(req), req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Done" });
});

const remove = catchAsync(async (req, res) => {
  await ApiKeyService.remove(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Key removed" });
});

export const ApiKeyController = { keys, key, report, create, change, turn, remove };
