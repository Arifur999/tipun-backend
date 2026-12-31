import { z } from "zod";
import { password } from "../account/account.validation.js";

const name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}<>]*$/u);

/** What a live key is tied to */
const guards = {
  allowedIps: z
    .array(z.union([z.ipv4(), z.ipv6()]))
    .min(1)
    .max(10)
    .transform((ips) => [...new Set(ips)]),
  dailyLimit: z.int().min(50).max(100_000),
};

const create = z.discriminatedUnion("kind", [z.object({ kind: z.literal("LIVE"), name, ...guards, password }), z.object({ kind: z.literal("TEST"), name })]);

/** A test key has only a name to change, and needs no password */
const change = z.object({ name, allowedIps: guards.allowedIps.optional(), dailyLimit: guards.dailyLimit.optional(), password: password.optional() });

export const ApiKeyValidation = { create, change, turn: z.object({ on: z.boolean(), password: password.optional() }) };

export type NewKeyInput = z.output<typeof create>;
export type ChangeKeyInput = z.output<typeof change>;
