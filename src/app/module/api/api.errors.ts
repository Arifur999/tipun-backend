import type { NextFunction, Request, Response } from "express";
import status from "http-status";
import { z } from "zod";
import { toAppError } from "../../errorHelpers/toAppError.js";
import { logger } from "../../shared/logger.js";

/** What a developer has to know: a short word their code can check, and a sentence for themself. */
interface ApiProblem {
  error: string;
  message: string;
  /** Goes with a question to us, so we can find the request in our log */
  request_id: string;
}

/** For example "to must be a Bangladeshi mobile number, like 01712345678" */
function explain({ issues: [issue] }: z.ZodError) {
  if (!issue) return "The request is not right";
  return issue.path.length > 0 ? `${issue.path.join(".")} ${issue.message}` : issue.message;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const apiErrorHandler = (err: unknown, req: Request, res: Response, next: NextFunction) => {
  const error = toAppError(err);
  const isWrongInput = err instanceof z.ZodError;
  const requestId = String(res.locals.requestId);
  if (error.statusCode >= 500) logger.error(`[${requestId}] ${req.method} ${req.originalUrl}`, err);
  if (error.retryAfter) res.setHeader("Retry-After", error.retryAfter);
  const body: ApiProblem = { error: error.code.toLowerCase(), message: isWrongInput ? explain(err) : error.message, request_id: requestId };
  res.status(isWrongInput ? status.UNPROCESSABLE_ENTITY : error.statusCode).json(body);
};
