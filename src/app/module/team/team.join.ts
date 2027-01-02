import AppError from "../../errorHelpers/AppError.js";
import { isTaken } from "../../errorHelpers/databaseError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { smsText } from "../../lib/messages.js";
import { prisma } from "../../lib/prisma.js";
import { tellOwner } from "../../lib/tellOwner.js";
import { countTry } from "../../lib/throttle.js";
import { isGuessable } from "../../utils/password.js";
import { maskPhone } from "../../utils/phone.js";
import { sendFirstConfirmMail } from "../auth/auth.email.js";
import type { Visitor, WithCookies } from "../auth/auth.interface.js";
import { addLogin, enter, hashPassword } from "../auth/auth.newLogin.js";
import type { InviteView } from "./team.interface.js";
import { TEAM_LIMITS } from "./team.limits.js";
import { inviteHash } from "./team.service.js";
import type { JoinInput } from "./team.validation.js";

/** An account that is suspended or closed takes nobody in. */
async function find(token: string) {
  const tokenHash = inviteHash(token);
  const invited = await prisma.teamInvite.findUnique({
    where: { tokenHash, expiresAt: { gt: new Date() }, business: { suspendedAt: null } },
    include: { business: { select: { name: true } } },
  });
  if (!invited) throw new AppError("LINK_EXPIRED");
  return invited;
}

/** Who invites you. Looking uses nothing up. */
async function look(token: string, visitor: Visitor): Promise<InviteView> {
  await countTry(TEAM_LIMITS.joinByIp, visitor.network);
  const { business, name, phone } = await find(token);
  return { business: business.name, name, phone: maskPhone(phone) };
}

/** Makes the login. Only this phone ever got the link, so the number is proven. */
async function join({ token, email, password, language }: JoinInput, visitor: Visitor): Promise<WithCookies<null>> {
  await countTry(TEAM_LIMITS.joinByIp, visitor.network);
  const { id, tokenHash, businessId, name, phone, maySend } = await find(token);
  if (isGuessable(password, { phone, email })) throw new AppError("WEAK_PASSWORD");
  const passwordHash = await hashPassword(password);

  const userId = await prisma
    .$transaction(async (tx) => {
      // Someone who shuts this account out right now has to find this person in it, or they would stay in
      await lockBusiness(tx, businessId);
      const open = { id, tokenHash, expiresAt: { gt: new Date() }, business: { suspendedAt: null } };
      const used = await tx.teamInvite.deleteMany({ where: open });
      if (used.count === 0) throw new AppError("LINK_EXPIRED");
      const newId = await addLogin(tx, { name, phone, email, language, passwordHash });
      await tx.businessMember.create({ data: { businessId, userId: newId, role: "STAFF", maySend } });
      await logActivity({ action: "team.joined", userId: newId, businessId, visitor }, tx);
      return newId;
    })
    .catch((error) => {
      throw isTaken(error) ? new AppError("PHONE_TAKEN") : error;
    });

  sendFirstConfirmMail({ id: userId, pendingEmail: email, language });
  // The login is there already. Nothing that goes wrong with this SMS may tell them otherwise.
  const about = "SMS about someone new in the team";
  inBackground(about, () => tellOwner(businessId, about, (ownersLanguage) => smsText.teamJoined(ownersLanguage, maskPhone(phone))));
  return enter(userId, visitor);
}

export const TeamJoin = { look, join };
