import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readId, readPaging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { AreaService } from "./area.service.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const list = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { orders: data, total } = await AreaService.list(customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your orders by area", data, meta: metaOf(paging, total) });
});

const ask = catchAsync(async (req, res) => {
  const data = await AreaService.ask(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "We work out the price", data });
});

const accept = catchAsync(async (req, res) => {
  await AreaService.accept(readId(req), req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Offer accepted" });
});

const cancel = catchAsync(async (req, res) => {
  await AreaService.cancel(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Order cancelled" });
});

export const AreaController = { list, ask, accept, cancel };
