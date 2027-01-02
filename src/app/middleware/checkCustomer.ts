import type { NextFunction, Request, Response } from "express";
import AppError from "../errorHelpers/AppError.js";
import type { Customer, Me } from "../module/auth/auth.interface.js";
import { requireSend } from "../module/team/team.rights.js";
import { checkAuth } from "./checkAuth.js";

const hasBusiness = (_req: Request, res: Response, next: NextFunction) => next((res.locals.me as Me).business ? undefined : new AppError("NOT_ALLOWED"));
const isOwner = (_req: Request, res: Response, next: NextFunction) =>
  next((res.locals.me as Customer).business.role === "OWNER" ? undefined : new AppError("OWNER_ONLY"));

/** Lets a request through for everyone who works for a customer. A Super Admin has no balance of their own. */
export const checkTeam = [checkAuth("CUSTOMER"), hasBusiness];

/** Only for the owner: keys, papers, money that leaves, the team itself and the limits of the account. */
export const checkOwner = [...checkTeam, isOwner];

/** Only after `checkTeam` */
export const checkSend = (_req: Request, res: Response, next: NextFunction) => {
  requireSend(res.locals.me as Customer);
  next();
};
