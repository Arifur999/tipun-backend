import type { UserRole } from "../../generated/prisma/client.js";
import AppError from "../errorHelpers/AppError.js";
import type { Visitor } from "../module/auth/auth.interface.js";
import { AuthService } from "../module/auth/auth.service.js";
import catchAsync from "../shared/catchAsync.js";

/** Lets a request through only for a logged-in person, and only with one of these roles when any are given. */
export const checkAuth = (...roles: UserRole[]) =>
  catchAsync(async (_req, res, next) => {
    const login = await AuthService.whoIs(res.locals.visitor as Visitor);
    if (!login) throw new AppError("NOT_LOGGED_IN");
    const { me, sessionId } = login;
    if (roles.length > 0 && !roles.includes(me.role)) throw new AppError("NOT_ALLOWED");
    Object.assign(res.locals, { me, sessionId });
    next();
  });
