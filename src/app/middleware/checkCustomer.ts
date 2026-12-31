import type { NextFunction, Request, Response } from "express";
import AppError from "../errorHelpers/AppError.js";
import type { Me } from "../module/auth/auth.interface.js";
import { checkAuth } from "./checkAuth.js";

const hasBusiness = (_req: Request, res: Response, next: NextFunction) => next((res.locals.me as Me).business ? undefined : new AppError("NOT_ALLOWED"));

/** Lets a request through only for someone who belongs to a customer. A Super Admin has no balance of their own. */
export const checkCustomer = [checkAuth("CUSTOMER"), hasBusiness];
