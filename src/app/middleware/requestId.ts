import { randomUUID } from "node:crypto";
import { NextFunction, Request, Response } from "express";

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Gives every request an id, echoed back as X-Request-Id, so a customer's error can be matched to a log line.
 * An id sent by Vercel or the frontend is kept when it looks safe.
 */
export const requestId = (req: Request, res: Response, next: NextFunction) => {
  const incoming = req.get("x-request-id");
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
};
