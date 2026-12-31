import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { toAppError } from "../errorHelpers/toAppError.js";
import { IErrorResponse } from "../interfaces/error.interfaces.js";
import { logger } from "../shared/logger.js";
import { loggedPath } from "./requestLogger.js";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const globalErrorHandler = (err: unknown, req: Request, res: Response, next: NextFunction) => {
  const error = toAppError(err);
  const requestId: string | undefined = res.locals.requestId;
  if (error.statusCode >= 500) logger.error(`[${requestId ?? "-"}] ${req.method} ${loggedPath(req.originalUrl.split("?")[0] ?? "")}`, err);
  if (error.retryAfter) res.setHeader("Retry-After", error.retryAfter);

  const body: IErrorResponse = {
    success: false,
    code: error.code,
    message: error.message,
    errorSource: err instanceof z.ZodError ? err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) : [],
    requestId,
  };
  res.status(error.statusCode).json(body);
};
