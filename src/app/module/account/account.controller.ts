import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { readId } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import { EmailService } from "../auth/auth.email.js";
import type { Customer, Login, Visitor } from "../auth/auth.interface.js";
import { AppService } from "./account.app.js";
import { closeMine } from "./account.closing.js";
import { DeviceService } from "./account.devices.js";
import { changePassword } from "./account.password.js";
import { AccountService } from "./account.service.js";

const loginOf = ({ locals: { me, sessionId } }: Response): Login => ({ me, sessionId });
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const get = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "How you log in", data: await AccountService.get(loginOf(res), visitorOf(res)) });
});

const password = catchAsync(async (req, res) => {
  const { cookies } = await changePassword(req.body, loginOf(res).me, visitorOf(res));
  res.setHeader("Set-Cookie", cookies);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Password changed" });
});

const email = catchAsync(async (req, res) => {
  const data = await EmailService.change(req.body, loginOf(res).me, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: data.sent ? "Open the link in the mail to confirm it" : "Nothing to change", data });
});

const logOutOne = catchAsync(async (req, res) => {
  await DeviceService.logOut(loginOf(res), visitorOf(res), readId(req));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Logged out there" });
});

const logOutOthers = catchAsync(async (_req, res) => {
  await DeviceService.logOut(loginOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Logged out everywhere else" });
});

const startApp = catchAsync(async (req, res) => {
  const data = await AppService.start(req.body, loginOf(res).me, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Add this to the app", data });
});

const confirmApp = catchAsync(async (req, res) => {
  await AppService.confirm(req.body, loginOf(res).me, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Login asks for the app from now on" });
});

const turnOffApp = catchAsync(async (req, res) => {
  await AppService.turnOff(req.body, loginOf(res).me, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Login codes come by SMS again" });
});

const backupCodes = catchAsync(async (req, res) => {
  const data = await AppService.newBackupCodes(req.body, loginOf(res).me, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Keep these codes, they are never shown again", data });
});

const close = catchAsync(async (req, res) => {
  await closeMine(req.body.password, res.locals.me as Customer, visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your account is closed" });
});

export const AccountController = { get, close, password, email, logOutOne, logOutOthers, startApp, confirmApp, turnOffApp, backupCodes };
