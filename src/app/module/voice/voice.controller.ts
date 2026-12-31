import type { Response } from "express";
import status from "http-status";
import catchAsync from "../../shared/catchAsync.js";
import { readId } from "../../shared/paging.js";
import sendResponse from "../../shared/sendResponse.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { VoiceService } from "./voice.service.js";
import { VoiceValidation } from "./voice.validation.js";

const customerOf = (res: Response) => res.locals.me as Customer;
const visitorOf = (res: Response) => res.locals.visitor as Visitor;

/** A sound file for the website to play */
export const sendSound = (res: Response, sound: Buffer) => res.set({ "Content-Type": "audio/wav", "Cache-Control": "no-store" }).send(sound);

const voices = catchAsync(async (_req, res) => {
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Your recordings", data: await VoiceService.all(customerOf(res)) });
});

const add = catchAsync(async (req, res) => {
  const { name } = VoiceValidation.add.parse(req.query);
  const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const data = await VoiceService.add({ name, file }, customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.CREATED, success: true, message: "We will listen to your recording", data });
});

const sound = catchAsync(async (req, res) => {
  sendSound(res, await VoiceService.sound(readId(req), customerOf(res)));
});

const remove = catchAsync(async (req, res) => {
  await VoiceService.remove(readId(req), customerOf(res), visitorOf(res));
  sendResponse(res, { httpStatus: status.OK, success: true, message: "Recording deleted" });
});

export const VoiceController = { voices, add, sound, remove };
