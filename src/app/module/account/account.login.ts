import type { User } from "../../../generated/prisma/client.js";
import type { Tx } from "../../lib/prisma.js";
import { shutOut } from "../../lib/trust.js";

/** Takes the login away for good. The name and the number stay with our records, but the number and the email are free for a new account. */
export async function eraseLogin(tx: Tx, { id, phone }: Pick<User, "id" | "phone">) {
  const unused = `closed-${id}`;
  await tx.user.update({
    where: { id },
    data: { status: "SUSPENDED", phone: unused, oldPhone: phone, email: `${unused}@tipun.invalid`, emailVerified: false, pendingEmail: null },
  });
  await shutOut([id], tx);
  await tx.account.deleteMany({ where: { userId: id } });
  await tx.twoFactor.deleteMany({ where: { userId: id } });
}
