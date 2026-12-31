import { NextFunction, Request, Response } from "express";
import { logger } from "../shared/logger.js";

/** Logs method, path, status and time taken once each response is sent. */
export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    logger.info(`[${res.locals.requestId ?? "-"}] ${req.method} ${req.path} ${res.statusCode} ${ms.toFixed(1)}ms`);
  });
  next();
};
