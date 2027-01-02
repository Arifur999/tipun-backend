import { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";
import { TeamJoin } from "../team/team.join.js";
import type { Me, Visitor, WithCookies } from "./auth.interface.js";
import { EmailService } from "./auth.email.js";
import { AuthService } from "./auth.service.js";
import { SignupService } from "./auth.signup.js";

const visitorOf = (res: Response) => res.locals.visitor as Visitor;

const send = <T>(res: Response, message: string, data?: T, httpStatus: number = status.OK) => sendResponse(res, { httpStatus, success: true, message, data });

/** Puts the cookies on the answer. The website copies them to the browser. */
const sendWithCookies = <T>(res: Response, message: string, { data, cookies }: WithCookies<T>) => {
  if (cookies.length > 0) res.setHeader("Set-Cookie", cookies);
  send(res, message, data);
};

const startSignup = catchAsync(async (req, res) => {
  send(res, "Code sent", await SignupService.start(req.body, visitorOf(res)), status.CREATED);
});

const resendSignupCode = catchAsync(async (req, res) => {
  await SignupService.resend(req.body.signupId, visitorOf(res));
  send(res, "New code sent");
});

const finishSignup = catchAsync(async (req, res) => {
  sendWithCookies(res, "Account created", await SignupService.finish(req.body.signupId, req.body.code, visitorOf(res)));
});

const lookAtInvite = catchAsync(async (req, res) => {
  send(res, "Your invite", await TeamJoin.look(req.body.token, visitorOf(res)));
});

const join = catchAsync(async (req, res) => {
  sendWithCookies(res, "Welcome to the team", await TeamJoin.join(req.body, visitorOf(res)));
});

const login = catchAsync(async (req, res) => {
  sendWithCookies(res, "Password accepted", await AuthService.login(req.body, visitorOf(res)));
});

const resendLoginCode = catchAsync(async (_req, res) => {
  await AuthService.resendLoginCode(visitorOf(res));
  send(res, "New code sent");
});

const finishLogin = catchAsync(async (req, res) => {
  sendWithCookies(res, "Logged in", await AuthService.finishLogin(req.body.code, req.body.rememberDevice, visitorOf(res)));
});

const me = catchAsync(async (_req, res) => {
  send(res, "Your account", res.locals.me as Me);
});

const logout = catchAsync(async (_req, res) => {
  sendWithCookies(res, "Logged out", await AuthService.logout(visitorOf(res)));
});

const forgotPassword = catchAsync(async (req, res) => {
  await AuthService.forgotPassword(req.body.email, visitorOf(res));
  send(res, "If this email has an account, a link is on its way");
});

const resetPassword = catchAsync(async (req, res) => {
  await AuthService.resetPassword(req.body.token, req.body.password, visitorOf(res));
  send(res, "Password changed");
});

const resendConfirmMail = catchAsync(async (_req, res) => {
  await EmailService.resend(res.locals.me as Me);
  send(res, "Mail sent");
});

const confirmEmail = catchAsync(async (req, res) => {
  await EmailService.confirm(req.body.token, visitorOf(res));
  send(res, "Email confirmed");
});

export const AuthController = {
  startSignup,
  resendSignupCode,
  finishSignup,
  lookAtInvite,
  join,
  login,
  resendLoginCode,
  finishLogin,
  me,
  logout,
  resendConfirmMail,
  confirmEmail,
  forgotPassword,
  resetPassword,
};
