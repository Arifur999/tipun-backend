import type { Request, Response } from "express";
import status from "http-status";
import { z } from "zod";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readId, readPaging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { DraftService } from "./campaign.draft.js";
import { CAMPAIGN_TABS, ReportService, RESULT_TABS } from "./campaign.report.js";
import { RunService } from "./campaign.run.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;
const readTab = <T extends string>(req: Request, tabs: [T]) =>
  z
    .enum(tabs)
    .catch("all" as T)
    .parse(req.query.tab);

const campaigns = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { campaigns: data, total } = await ReportService.all(readTab(req, CAMPAIGN_TABS), customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your campaigns", data, meta: metaOf(paging, total) });
});

const create = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "Draft saved", data: await DraftService.create(req.body, customerOf(res)) });
});

const change = catchAsync(async (req, res) => {
  const data = await DraftService.change(readId(req), req.body, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Draft saved", data });
});

const remove = catchAsync(async (req, res) => {
  await DraftService.remove(readId(req), customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Draft deleted" });
});

const test = catchAsync(async (req, res) => {
  await DraftService.test(readId(req), customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Test SMS sent" });
});

const start = catchAsync(async (req, res) => {
  await RunService.start(readId(req), req.body.maxCost, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Campaign started" });
});

const move = catchAsync(async (req, res) => {
  await RunService.move(readId(req), req.body.to, customerOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Done" });
});

const cancel = catchAsync(async (req, res) => {
  await RunService.cancel(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Campaign cancelled" });
});

const campaign = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your campaign", data: await ReportService.get(readId(req), customerOf(res)) });
});

const people = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { people: data, total } = await ReportService.people(readId(req), readTab(req, RESULT_TABS), customerOf(res), paging);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "What happened with each person", data, meta: metaOf(paging, total) });
});

const everyone = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Everyone", data: await ReportService.everyone(readId(req), customerOf(res)) });
});

export const CampaignController = { campaigns, create, change, remove, test, start, move, cancel, campaign, people, everyone };
