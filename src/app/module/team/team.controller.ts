import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { readId } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { TeamService } from "./team.service.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;
const done = (res: Response, message: string) => sendResponse(res, { httpStatus: status.OK, success: true, message });

const get = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your team", data: await TeamService.get(customerOf(res)) });
});

const invite = catchAsync(async (req, res) => {
  await TeamService.invite(req.body, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "Invite sent" });
});

const takeBack = catchAsync(async (req, res) => {
  await TeamService.takeBack(readId(req), customerOf(res), visitorOf(res));
  done(res, "Invite taken back");
});

const allow = catchAsync(async (req, res) => {
  await TeamService.allow(readId(req), req.body, customerOf(res), visitorOf(res));
  done(res, "May send now");
});

const stop = catchAsync(async (req, res) => {
  await TeamService.stop(readId(req), customerOf(res), visitorOf(res));
  done(res, "May not send any more");
});

const remove = catchAsync(async (req, res) => {
  await TeamService.remove(readId(req), customerOf(res), visitorOf(res));
  done(res, "Removed from the team");
});

export const TeamController = { get, invite, takeBack, allow, stop, remove };
