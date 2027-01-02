import { randomBytes } from "node:crypto";
import type { Language } from "../../../generated/prisma/client.js";
import { env } from "../../../config/env.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { lockBusiness } from "../../lib/lockBusiness.js";
import { smsText } from "../../lib/messages.js";
import { prisma, type Tx } from "../../lib/prisma.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import { logger } from "../../shared/logger.js";
import { keyedHash } from "../../utils/secrets.js";
import { eraseLogin } from "../account/account.login.js";
import { requirePassword } from "../account/account.password.js";
import type { Customer, Visitor } from "../auth/auth.interface.js";
import { requireVerified } from "../kyc/kyc.level.js";
import type { TeamView } from "./team.interface.js";
import { TEAM_LIMITS } from "./team.limits.js";
import type { InviteInput } from "./team.validation.js";

const INVITE_HOURS = 48;
const MAX_TEAM = 10;

export const inviteHash = (token: string) => keyedHash(`team-invite:${token}`);
const isOpen = () => ({ expiresAt: { gt: new Date() } });

async function get({ business }: Customer): Promise<TeamView> {
  const businessId = business.id;
  const [members, invites] = await Promise.all([
    prisma.businessMember.findMany({ where: { businessId, role: "STAFF" }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    prisma.teamInvite.findMany({ where: { businessId, ...isOpen() }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    members: members.map(({ id, maySend, createdAt, user }) => ({ id, name: user.name, phone: user.phone, maySend, joinedAt: createdAt })),
    invites: invites.map(({ id, name, phone, maySend, expiresAt }) => ({ id, name, phone, maySend, endsAt: expiresAt })),
    max: MAX_TEAM,
  };
}

function linkFor(language: Language, token: string) {
  const url = new URL(language === "en" ? "/en/join" : "/join", env.WEB_URL);
  // Behind the #, which a browser sends to no server, so the token is in no log
  url.hash = `token=${token}`;
  return url.toString();
}

async function requireRoom(tx: Tx, businessId: string) {
  const members = await tx.businessMember.count({ where: { businessId, role: "STAFF" } });
  const invites = await tx.teamInvite.count({ where: { businessId, ...isOpen() } });
  if (members + invites >= MAX_TEAM) throw new AppError("TEAM_FULL");
}

/**
 * Sends someone a link to make a login of their own. Inviting the same number again ends the link from before.
 * A number that has an account already gets another SMS. The owner sees no difference, or this form would tell who our customers are.
 */
async function invite({ password, ...person }: InviteInput, me: Customer, visitor: Visitor) {
  const { name, phone } = person;
  const businessId = me.business.id;
  requireVerified(me.business);
  await requirePassword(password, me, visitor);
  await countTry(TEAM_LIMITS.invite, businessId);
  await countTry(TEAM_LIMITS.invitePhone, phone);

  const isKnown = (await prisma.user.count({ where: { phone } })) > 0;
  const token = randomBytes(18).toString("base64url");
  const { id } = await prisma.$transaction(async (tx) => {
    // Two invites at the same moment would both find the last free place
    await lockBusiness(tx, businessId);
    if ((await tx.businessMember.count({ where: { businessId, user: { phone } } })) > 0) throw new AppError("ALREADY_EXISTS");
    await tx.teamInvite.deleteMany({ where: { businessId, phone } });
    await requireRoom(tx, businessId);
    await logActivity({ action: "team.invited", userId: me.id, businessId, note: `${name}, ${phone}`, visitor }, tx);
    const expiresAt = new Date(Date.now() + INVITE_HOURS * 3_600_000);
    return tx.teamInvite.create({ data: { ...person, businessId, tokenHash: isKnown ? null : inviteHash(token), expiresAt } });
  });

  // Nothing the owner typed is in the SMS. A name can be a whole message, and this one goes to a number that never asked for it.
  const text = isKnown ? smsText.teamKnown(me.language) : smsText.teamInvite(me.language, linkFor(me.language, token));
  await sms.send(phone, text).catch(async (error: unknown) => {
    logger.error("SMS with an invite was not sent", error);
    await prisma.teamInvite.deleteMany({ where: { id } });
    throw new AppError("SMS_NOT_SENT");
  });
}

/** The link in the SMS stops working. */
async function takeBack(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const invited = await tx.teamInvite.findFirst({ where: { id, businessId } });
    const { count } = await tx.teamInvite.deleteMany({ where: { id, businessId } });
    if (!invited || count === 0) throw new AppError("NOT_FOUND");
    await logActivity({ action: "team.uninvited", userId: me.id, businessId, note: `${invited.name}, ${invited.phone}`, visitor }, tx);
  });
}

async function setMaySend(id: string, maySend: boolean, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const mine = { id, businessId, role: "STAFF" as const };
    const member = await tx.businessMember.findFirst({ where: mine, include: { user: true } });
    if (!member) throw new AppError("NOT_FOUND");
    const { count } = await tx.businessMember.updateMany({ where: { ...mine, maySend: !maySend }, data: { maySend } });
    if (count === 0) return;
    const note = `${member.user.name}, ${member.user.phone}: ${maySend ? "may send" : "may not send"}`;
    await logActivity({ action: "team.changed", userId: me.id, businessId, note, visitor }, tx);
  });
}

/** From now on they can spend the balance, so this asks for the password. */
async function allow(id: string, { password }: { password: string }, me: Customer, visitor: Visitor) {
  await requirePassword(password, me, visitor);
  await setMaySend(id, true, me, visitor);
}

/** They can still prepare things, but nothing goes out. */
const stop = (id: string, me: Customer, visitor: Visitor) => setMaySend(id, false, me, visitor);

/** Their login is gone at once, and the number is free again. No password: when someone leaves in anger, every second counts. */
async function remove(id: string, me: Customer, visitor: Visitor) {
  const businessId = me.business.id;
  await prisma.$transaction(async (tx) => {
    const member = await tx.businessMember.findFirst({ where: { id, businessId, role: "STAFF" }, include: { user: true } });
    const { count } = await tx.businessMember.deleteMany({ where: { id, businessId, role: "STAFF" } });
    if (!member || count === 0) throw new AppError("NOT_FOUND");
    await eraseLogin(tx, member.user);
    await logActivity({ action: "team.removed", userId: me.id, businessId, note: `${member.user.name}, ${member.user.phone}`, visitor }, tx);
  });
}

export const TeamService = { get, invite, takeBack, allow, stop, remove };
