import { isIP } from "node:net";
import { NextFunction, Request, Response } from "express";
import { env } from "../../config/env.js";
import AppError from "../errorHelpers/AppError.js";
import { networkOf } from "../lib/throttle.js";
import { plainIp } from "../utils/plainIp.js";
import { sameText } from "../utils/secrets.js";

/**
 * Login and sign up work only for our own website, which proves itself with WEB_APP_KEY.
 * That is also why its word on the visitor's IP address can be trusted. From anyone else that header would be a way around our limits.
 */
export const webOnly = (req: Request, res: Response, next: NextFunction) => {
  if (!sameText(req.get("x-web-key") ?? "", env.WEB_APP_KEY)) return next(new AppError("WEBSITE_ONLY"));
  const visitorIp = req.get("x-client-ip") ?? "";
  const ip = plainIp(isIP(visitorIp) ? visitorIp : (req.ip ?? "unknown"));
  res.locals.visitor = {
    ip,
    network: networkOf(ip),
    userAgent: (req.get("user-agent") ?? "").slice(0, 300),
    cookie: req.get("cookie") ?? "",
  };
  next();
};
