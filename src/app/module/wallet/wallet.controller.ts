import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readId, readPaging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { LowBalance } from "./wallet.low.js";
import { PayoutService } from "./wallet.payout.js";
import { RechargeService } from "./wallet.recharge.js";
import { WalletService } from "./wallet.service.js";

const customerOf = (res: Response) => res.locals.me as Customer;

const wallet = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your balance", data: await WalletService.get(customerOf(res)) });
});

const entries = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { entries: data, total } = await WalletService.listEntries(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Every change of your balance", data, meta: metaOf(paging, total) });
});

const setLowBalance = catchAsync(async (req, res) => {
  await LowBalance.set(req.body.amount, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Saved" });
});

const recharges = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { recharges: data, total } = await RechargeService.list(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your recharges", data, meta: metaOf(paging, total) });
});

const startRecharge = catchAsync(async (req, res) => {
  const data = await RechargeService.start(req.body, customerOf(res), res.locals.visitor as Visitor);
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "Recharge started", data });
});

const recharge = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your recharge", data: await RechargeService.get(readId(req), customerOf(res)) });
});

const cancelRecharge = catchAsync(async (req, res) => {
  await RechargeService.cancel(readId(req), customerOf(res), res.locals.visitor as Visitor);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Recharge cancelled" });
});

const testResult = catchAsync(async (req, res) => {
  await RechargeService.pressTestButton(readId(req), req.body.state, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Done" });
});

const payouts = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { payouts: data, total } = await PayoutService.list(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Money you asked back", data, meta: metaOf(paging, total) });
});

const askPayout = catchAsync(async (req, res) => {
  await PayoutService.ask(req.body, customerOf(res), res.locals.visitor as Visitor);
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "We will send it back" });
});

export const WalletController = { setLowBalance, payouts, askPayout, wallet, entries, recharges, startRecharge, recharge, cancelRecharge, testResult };
