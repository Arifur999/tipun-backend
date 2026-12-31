import { NextFunction, Request, Response } from "express";
import { logger } from "../shared/logger.js";

/** The path for the log, without the code of a link in an SMS: whoever has it can answer for that person. */
export const loggedPath = (path: string) => path.replace(/(\/replies\/)[^/]+/i, "$1…");

/** Logs method, path, status and time taken once each response is sent. */
export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = process.hrtime.bigint();
  // Read now: a router shortens the path to its own part. Never the query, a search can hold a phone number.
  const { method } = req;
  const path = loggedPath(req.path);
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.info(`[${res.locals.requestId ?? "-"}] ${method} ${path} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
};
