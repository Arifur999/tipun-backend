import type { NextFunction, Request, Response } from "express";
import AppError from "../errorHelpers/AppError.js";
import type { Me } from "../module/auth/auth.interface.js";
import { checkAuth } from "./checkAuth.js";

const hasApp = (_req: Request, res: Response, next: NextFunction) => next((res.locals.me as Me).appOn ? undefined : new AppError("APP_NEEDED"));

/** A Super Admin sees everything of everyone, so a code by SMS is not enough for them: a stolen SIM card would open it all. */
export const checkAdmin = [checkAuth("SUPER_ADMIN"), hasApp];
