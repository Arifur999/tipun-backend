import { Router, type Request, type Response } from "express";
import status from "http-status";
import { z } from "zod";
import AppError from "../../errorHelpers/AppError.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { webOnly } from "../../middleware/webOnly.js";
import catchAsync from "../../shared/catchAsync.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Visitor } from "../auth/auth.interface.js";
import { ReplyService } from "./reply.service.js";

const replyBody = z.object({ answer: z.enum(["CONFIRMED", "CANCELLED", "STOP", "ALLOW"]) });

const visitorOf = (res: Response) => res.locals.visitor as Visitor;
const readCode = (req: Request) => {
  const code = z
    .string()
    .regex(/^[A-Za-z0-9]{8}$/)
    .safeParse(req.params.code);
  if (!code.success) throw new AppError("NOT_FOUND");
  return code.data;
};

const page = catchAsync(async (req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your SMS", data: await ReplyService.get(readCode(req), visitorOf(res)) });
});

const answer = catchAsync(async (req, res) => {
  const [code, visitor] = [readCode(req), visitorOf(res)];
  const { answer: choice } = req.body as z.output<typeof replyBody>;
  if (choice === "STOP") await ReplyService.stop(code, visitor);
  else if (choice === "ALLOW") await ReplyService.allow(code, visitor);
  else await ReplyService.answer(code, choice, visitor);
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Thank you" });
});

const router = Router();

router.use(webOnly);
router.get("/:code", page);
router.post("/:code", validateRequest(replyBody), answer);

/** The page behind the link in an SMS. Nobody logs in for it. */
export const ReplyRoutes = router;
