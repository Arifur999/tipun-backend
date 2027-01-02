import { randomBytes } from "node:crypto";
import type { Language, UserRole } from "../../../generated/prisma/client.js";
import { auth } from "../../lib/auth.js";
import type { Tx } from "../../lib/prisma.js";
import { authHeaders, callAuth } from "./auth.better.js";
import { standInEmail } from "./auth.email.js";
import type { Visitor, WithCookies } from "./auth.interface.js";

interface NewLogin {
  name: string;
  /** Proven to be theirs */
  phone: string;
  /** Typed, and not proven yet */
  email: string;
  language?: Language;
  role?: UserRole;
  passwordHash: string;
}

export const hashPassword = async (password: string) => (await auth.$context).password.hash(password);

/** A person who can log in with this number and password. */
export async function addLogin(tx: Tx, { email, passwordHash, ...person }: NewLogin) {
  const user = await tx.user.create({
    data: {
      ...person,
      email: standInEmail(person.phone),
      pendingEmail: email,
      // Better Auth counts wrong login codes on this row. The secret is a placeholder until an authenticator app is set up.
      twoFactor: { create: { secret: randomBytes(32).toString("hex"), backupCodes: "" } },
    },
  });
  await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
  return user.id;
}

/** Logs someone in whose number was proven a moment ago. */
export async function enter(userId: string, visitor: Visitor): Promise<WithCookies<null>> {
  const headers = authHeaders(visitor, { ignoreSession: true });
  const { cookies } = await callAuth(() => auth.api.startSessionAfterSignup({ body: { userId }, headers, returnHeaders: true }));
  return { data: null, cookies };
}
