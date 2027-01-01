import { randomInt } from "node:crypto";
import { ZodError } from "zod";
import AppError from "../../errorHelpers/AppError.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { countTry, uncountTry } from "../../lib/throttle.js";
import type { Caller } from "../../middleware/checkKey.js";
import { keyedHash, sameText } from "../../utils/secrets.js";
import { readRef, refOf } from "../sms/sms.ref.js";
import { leadsAway } from "../sms/sms.rules.js";
import { sendOne } from "../sms/sms.send.js";
import { forbidHarm } from "../watch/watch.flag.js";
import { API_LIMITS, phoneOf } from "./api.limits.js";
import type { OtpInput, VerifyInput } from "./api.validation.js";

const SECONDS = 300;
const MAX_TRIES = 5;
/** With a test key no SMS arrives, so the code is always the start of this */
const TEST_CODE = "12345678";

export interface OtpAnswer {
  id: string;
  status: "sent";
  expires_in: number;
}

export type OtpResult = { valid: true } | { valid: false; reason: "wrong_code" | "expired" | "already_used" | "too_many_tries"; tries_left: number };

const makeCode = (length: number) =>
  randomInt(10 ** length)
    .toString()
    .padStart(length, "0");
const hashOf = (phone: string, code: string) => keyedHash(`otp:${phone}:${code}`);

async function start({ to: phone, length, language, brand }: OtpInput, caller: Caller): Promise<OtpAnswer> {
  const { keyId, isTest, business } = caller;
  const name = brand ?? business.name;
  if (leadsAway(name)) {
    const message = brand ? "must be a name without a link or a phone number" : "is needed, because the name of your business holds a link or a phone number";
    throw new ZodError([{ code: "custom", path: ["brand"], message, input: name }]);
  }
  await forbidHarm([name], { businessId: business.id, kind: "API", apiKeyId: keyId, isTest });
  await countTry(API_LIMITS.codes, phoneOf(caller, phone));
  await countTry(API_LIMITS.codesPerDay, phoneOf(caller, phone));
  const code = isTest ? TEST_CODE.slice(0, length) : makeCode(length);
  const otp = await prisma.otp.create({
    data: { businessId: business.id, phone, isTest, codeHash: hashOf(phone, code), expiresAt: new Date(Date.now() + SECONDS * 1000) },
  });
  if (!isTest) {
    const write = (digits: string) => smsText.otp(language, name, digits);
    try {
      // The code stays out of our database, so nobody who reads it there can use it
      await sendOne({ businessId: business.id, phone, text: write(code) }, { keyId, kept: write("•".repeat(length)) });
    } catch (error) {
      await prisma.otp.deleteMany({ where: { id: otp.id } });
      // Nothing left us, so it is no code this phone got. When the supplier had it, nobody knows, and it counts.
      if (!(error instanceof AppError && error.code === "SMS_NOT_SENT"))
        for (const limit of [API_LIMITS.codes, API_LIMITS.codesPerDay]) await uncountTry(limit, phoneOf(caller, phone));
      throw error;
    }
  }
  return { id: refOf("otp", otp), status: "sent", expires_in: SECONDS };
}

/** Checks a code. A right one works once, and five wrong ones close it. */
async function verify({ id: ref, code }: VerifyInput, { isTest, business }: Caller): Promise<OtpResult> {
  const where = { id: readRef("otp", ref), businessId: business.id, isTest };
  // Counting comes first and in one statement, so many guesses at the same moment are still counted one by one
  const [otp] = await prisma.otp.updateManyAndReturn({
    where: { ...where, usedAt: null, attempts: { lt: MAX_TRIES }, expiresAt: { gt: new Date() } },
    data: { attempts: { increment: 1 } },
  });
  if (otp) {
    if (!sameText(otp.codeHash, hashOf(otp.phone, code))) {
      const triesLeft = MAX_TRIES - otp.attempts;
      // After the last one only a new code helps, and that is what this reason says
      return { valid: false, reason: triesLeft > 0 ? "wrong_code" : "too_many_tries", tries_left: triesLeft };
    }
    const { count } = await prisma.otp.updateMany({ where: { id: otp.id, usedAt: null }, data: { usedAt: new Date() } });
    if (count > 0) return { valid: true };
  }
  const closed = await prisma.otp.findFirst({ where });
  if (!closed) throw new AppError("NOT_FOUND");
  const reason = closed.usedAt ? "already_used" : closed.expiresAt <= new Date() ? "expired" : "too_many_tries";
  return { valid: false, reason, tries_left: 0 };
}

export const ApiOtpService = { start, verify };
