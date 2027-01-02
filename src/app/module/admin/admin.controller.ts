import type { Request, Response } from "express";
import status from "http-status";
import { z } from "zod";
import { KycFileKind } from "../../../generated/prisma/enums.js";
import AppError from "../../errorHelpers/AppError.js";
import catchAsync from "../../shared/catchAsync.js";
import { metaOf, readFind, readId, readPaging, readTab, type Paging } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import { AREA_TABS, AreaReview } from "../area/area.review.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { ReviewService } from "../campaign/campaign.review.js";
import { CHECK_TABS, KycReview } from "../kyc/kyc.review.js";
import { NewsAdmin } from "../news/news.admin.js";
import { SentService } from "../sent/sent.service.js";
import { sendSound } from "../voice/voice.controller.js";
import { VOICE_TABS, VoiceReview } from "../voice/voice.review.js";
import { PAYOUT_TABS, PayoutReview } from "../wallet/wallet.payout.review.js";
import { RECHARGE_TABS, RechargeReview } from "../wallet/wallet.review.js";
import { WATCH_TABS, WatchReview } from "../watch/watch.review.js";
import { CUSTOMER_TABS, CustomerService } from "./admin.customers.js";
import { IdentityService } from "./admin.identity.js";
import { LOG_TABS, LogService } from "./admin.log.js";
import { PriceService } from "./admin.prices.js";
import { TodayService } from "./admin.today.js";

const adminOf = (res: Response) => res.locals.me as Me;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const answer = (res: Response, message: string, data?: unknown) => sendResponse(res, { httpStatus: status.OK, success: true, message, data });
const answerPage = (res: Response, message: string, data: unknown[], paging: Paging, total: number) =>
  sendResponse(res, { httpStatus: status.OK, success: true, message, data, meta: metaOf(paging, total) });

const today = catchAsync(async (_req, res) => answer(res, "Today", await TodayService.get()));

const stopAll = catchAsync(async (_req, res) => {
  await TodayService.stopAll(adminOf(res), visitorOf(res));
  answer(res, "All sending is stopped for everyone");
});

const allowAll = catchAsync(async (req, res) => {
  await TodayService.allowAll(req.body.password, adminOf(res), visitorOf(res));
  answer(res, "Sending goes on");
});

const checks = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { checks: data, total } = await KycReview.list(readTab(req, CHECK_TABS), paging);
  answerPage(res, "Papers to check", data, paging, total);
});

const check = catchAsync(async (req, res) => answer(res, "One check", await KycReview.get(readId(req))));

const showNid = catchAsync(async (req, res) => answer(res, "The NID number", await KycReview.showNid(readId(req), adminOf(res), visitorOf(res))));

/** The file as it is. The website passes it on with headers that keep it from doing anything. */
const paper = catchAsync(async (req, res) => {
  const kind = z.enum(KycFileKind).safeParse(req.params.kind);
  if (!kind.success) throw new AppError("NOT_FOUND");
  const { type, data } = await KycReview.open(readId(req), kind.data, adminOf(res), visitorOf(res));
  res.set({ "Content-Type": type, "Cache-Control": "no-store" }).send(data);
});

const approvePapers = catchAsync(async (req, res) => {
  await KycReview.approve(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Papers approved");
});

const sendBackPapers = catchAsync(async (req, res) => {
  const { submittedAt, reason } = req.body;
  await KycReview.decide({ checkId: readId(req), submittedAt, reason }, adminOf(res), visitorOf(res));
  answer(res, "Papers sent back");
});

const recharges = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { recharges: data, total } = await RechargeReview.list(readTab(req, RECHARGE_TABS), readFind(req), paging);
  answerPage(res, "Recharges to look at", data, paging, total);
});

const acceptRecharge = catchAsync(async (req, res) => {
  await RechargeReview.accept(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Money added");
});

const closeRecharge = catchAsync(async (req, res) => {
  await RechargeReview.close(readId(req), req.body.reason, adminOf(res), visitorOf(res));
  answer(res, "Recharge closed");
});

const payouts = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { payouts: data, total } = await PayoutReview.list(readTab(req, PAYOUT_TABS), paging);
  answerPage(res, "Money to send back", data, paging, total);
});

const sendPayout = catchAsync(async (req, res) => {
  await PayoutReview.send(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Written down as sent");
});

const refusePayout = catchAsync(async (req, res) => {
  await PayoutReview.refuse(readId(req), req.body.reason, adminOf(res), visitorOf(res));
  answer(res, "The money is on the balance again");
});

const campaigns = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { campaigns: data, total } = await ReviewService.waiting(paging);
  answerPage(res, "Campaigns to read", data, paging, total);
});

const releaseCampaign = catchAsync(async (req, res) => {
  await ReviewService.release(readId(req), adminOf(res), visitorOf(res));
  answer(res, "Campaign released");
});

const refuseCampaign = catchAsync(async (req, res) => {
  await ReviewService.refuse(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Campaign refused");
});

const voices = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { voices: data, total } = await VoiceReview.list(readTab(req, VOICE_TABS), paging);
  answerPage(res, "Recordings", data, paging, total);
});

const voiceSound = catchAsync(async (req, res) => {
  sendSound(res, await VoiceReview.sound(readId(req)));
});

const approveVoice = catchAsync(async (req, res) => {
  await VoiceReview.decide(readId(req), null, adminOf(res), visitorOf(res));
  answer(res, "Recording approved");
});

const refuseVoice = catchAsync(async (req, res) => {
  await VoiceReview.decide(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Recording refused");
});

const rules = catchAsync(async (_req, res) => answer(res, "What holds a campaign back", await ReviewService.rules()));

const setRules = catchAsync(async (req, res) => {
  await ReviewService.setRules(req.body, adminOf(res), visitorOf(res));
  answer(res, "Rules saved");
});

const areas = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { orders: data, total } = await AreaReview.list(readTab(req, AREA_TABS), paging);
  answerPage(res, "Orders by area", data, paging, total);
});

const offerArea = catchAsync(async (req, res) => {
  await AreaReview.offer(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Offer sent");
});

const refuseArea = catchAsync(async (req, res) => {
  await AreaReview.refuse(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Order refused");
});

const finishArea = catchAsync(async (req, res) => {
  await AreaReview.finish(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Order done");
});

/** The id is the one of the customer. */
const watched = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { watched: data, total } = await WatchReview.list(readTab(req, WATCH_TABS), paging);
  answerPage(res, "Customers who tried something that is not allowed", data, paging, total);
});

const watchFine = catchAsync(async (req, res) => {
  await WatchReview.decide(readId(req), { ...req.body, reason: null }, adminOf(res), visitorOf(res));
  answer(res, "Nothing wrong after all");
});

const watchWarn = catchAsync(async (req, res) => {
  await WatchReview.decide(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Warning sent");
});

const messages = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { texts, total } = await WatchReview.sentTexts(readId(req), paging, adminOf(res), visitorOf(res));
  answerPage(res, "What this customer sent", texts, paging, total);
});

const sentTo = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { found, total } = await SentService.toNumber(readFind(req), adminOf(res), visitorOf(res), paging);
  answerPage(res, "What this number got", found, paging, total);
});

const customers = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { customers: data, total } = await CustomerService.list(readTab(req, CUSTOMER_TABS), readFind(req), paging);
  answerPage(res, "Customers", data, paging, total);
});

const customer = catchAsync(async (req, res) => answer(res, "One customer", await CustomerService.get(readId(req))));

const suspend = catchAsync(async (req, res) => {
  await CustomerService.suspend(readId(req), req.body.reason, adminOf(res), visitorOf(res));
  answer(res, "Customer suspended");
});

const allow = catchAsync(async (req, res) => {
  await CustomerService.allow(readId(req), req.body.password, adminOf(res), visitorOf(res));
  answer(res, "Customer can go on");
});

const changeBalance = catchAsync(async (req, res) => {
  await CustomerService.changeBalance(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Balance changed");
});

const askPayout = catchAsync(async (req, res) => {
  await CustomerService.askPayout(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Waits to be sent back");
});

const cancelCampaigns = catchAsync(async (req, res) => {
  await CustomerService.cancelCampaigns(readId(req), adminOf(res), visitorOf(res));
  answer(res, "Campaigns cancelled");
});

const forgetLink = catchAsync(async (req, res) => {
  await ReviewService.forgetLink(readId(req), req.body.link, adminOf(res), visitorOf(res));
  answer(res, "Link forgotten");
});

const closeCustomer = catchAsync(async (req, res) => {
  await CustomerService.close(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Account closed");
});

const changePhone = catchAsync(async (req, res) => {
  await IdentityService.changePhone(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Number changed");
});

const changeEmail = catchAsync(async (req, res) => {
  await IdentityService.changeEmail(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "A link is on its way to the new address");
});

const changeName = catchAsync(async (req, res) => {
  await IdentityService.changeName(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Name changed");
});

const setOwnPrices = catchAsync(async (req, res) => {
  await CustomerService.setOwnPrices(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Prices saved");
});

const setSender = catchAsync(async (req, res) => {
  await CustomerService.setSender(readId(req), req.body, adminOf(res), visitorOf(res));
  answer(res, "Name saved");
});

const turnOffApp = catchAsync(async (req, res) => {
  await CustomerService.turnOffApp(readId(req), req.body.password, adminOf(res), visitorOf(res));
  answer(res, "Authenticator app turned off");
});

const prices = catchAsync(async (_req, res) => answer(res, "Prices", await PriceService.get()));

const savePrices = catchAsync(async (req, res) => {
  await PriceService.save(req.body, adminOf(res), visitorOf(res));
  answer(res, "Prices start at midnight");
});

const news = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { news: data, total } = await NewsAdmin.list(paging);
  answerPage(res, "Notices to all customers", data, paging, total);
});

const addNews = catchAsync(async (req, res) => {
  await NewsAdmin.add(req.body, adminOf(res), visitorOf(res));
  answer(res, "Every customer sees it now");
});

const endNews = catchAsync(async (req, res) => {
  await NewsAdmin.end(readId(req), adminOf(res), visitorOf(res));
  answer(res, "Nobody sees it any more");
});

const readBusiness = (req: Request) => z.uuid().nullable().catch(null).parse(req.query.customer);

const log = catchAsync(async (req, res) => {
  const paging = readPaging(req);
  const { entries, total } = await LogService.list(readTab(req, LOG_TABS), readBusiness(req), paging);
  answerPage(res, "Who did what", entries, paging, total);
});

const logFile = catchAsync(async (req, res) =>
  answer(res, "Who did what, for a file", await LogService.file(readTab(req, LOG_TABS), readBusiness(req), adminOf(res), visitorOf(res))),
);

export const AdminController = {
  today,
  stopAll,
  allowAll,
  checks,
  check,
  showNid,
  paper,
  approvePapers,
  sendBackPapers,
  recharges,
  acceptRecharge,
  closeRecharge,
  payouts,
  sendPayout,
  refusePayout,
  campaigns,
  releaseCampaign,
  refuseCampaign,
  voices,
  voiceSound,
  approveVoice,
  refuseVoice,
  rules,
  setRules,
  areas,
  offerArea,
  refuseArea,
  finishArea,
  watched,
  watchFine,
  watchWarn,
  messages,
  sentTo,
  customers,
  customer,
  suspend,
  allow,
  changeBalance,
  askPayout,
  cancelCampaigns,
  forgetLink,
  closeCustomer,
  changePhone,
  changeEmail,
  changeName,
  setOwnPrices,
  setSender,
  turnOffApp,
  prices,
  savePrices,
  news,
  addNews,
  endNews,
  log,
  logFile,
};
