import { z } from "zod";
import { smsText } from "../sms/sms.validation.js";
import { DISTRICTS } from "./area.districts.js";

const DAY = 86_400_000;
/** An empty box is the same as none. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^\P{Cc}*$/u)
    .transform((text) => text || null)
    .nullable()
    .default(null);

const about = {
  district: z.enum(DISTRICTS),
  /** Upazilas, thanas or markets, such as "Sonaimuri, Chatkhil" */
  places: line(200),
  /** Fewer than this is not worth a supplier's time */
  people: z.int().min(100).max(1_000_000),
  startAt: z.iso
    .datetime()
    .transform((time) => new Date(time))
    .refine((time) => time.getTime() < Date.now() + 60 * DAY)
    .nullable(),
  /** Who should get it, such as "shop owners" */
  note: line(300),
};

/** We have no names and no links for these people. */
const areaText = smsText.refine((text) => !/\{(?:name|নাম|link|লিংক)\}/.test(text), "cannot hold a name or a link of its own");

export const AreaValidation = {
  ask: z.discriminatedUnion("channel", [
    z.object({ channel: z.literal("SMS"), text: areaText, ...about }),
    z.object({ channel: z.literal("CALL"), voiceId: z.uuid(), ...about }),
  ]),
  /** What was on the screen. Another offer by now is no yes. */
  accept: z.object({ people: z.int().positive(), total: z.string().regex(/^\d{1,10}\.\d{2}$/) }),
};

export type AskInput = z.output<typeof AreaValidation.ask>;
export type AcceptInput = z.output<typeof AreaValidation.accept>;
