import { prisma, type Tx } from "./prisma.js";

export type ActionGroup = "login" | "kyc" | "money" | "sending";

/** Everything we write down, and under which heading a Super Admin finds it */
export const ACTIONS = {
  "account.created": "login",
  login: "login",
  "login.blocked": "login",
  "login.code_blocked": "login",
  logout: "login",
  "device.logged_out": "login",
  "password.changed": "login",
  "email.changed": "login",
  "email.confirmed": "login",
  "app.on": "login",
  "app.off": "login",
  "app.new_codes": "login",
  "customer.suspended": "login",
  "customer.allowed": "login",
  "phone.changed": "login",
  "name.changed": "login",
  "account.closed": "login",
  "account.erased": "login",
  "team.invited": "login",
  "team.uninvited": "login",
  "team.joined": "login",
  "team.changed": "login",
  "team.removed": "login",
  "log.downloaded": "login",
  "customer.warned": "sending",
  "watch.fine": "sending",
  "messages.read": "sending",
  "number.searched": "sending",
  "recharge.started": "money",
  "recharge.accepted": "money",
  "recharge.closed": "money",
  "payout.asked": "money",
  "payout.sent": "money",
  "payout.refused": "money",
  "balance.changed": "money",
  "price.changed": "money",
  "price.agreed": "money",
  "limit.changed": "money",
  "list.saved": "sending",
  "list.changed": "sending",
  "list.deleted": "sending",
  "number.stopped": "sending",
  "number.allowed": "sending",
  "campaign.started": "sending",
  "campaign.cancelled": "sending",
  "campaign.released": "sending",
  "campaign.refused": "sending",
  "link.forgotten": "sending",
  "area.asked": "sending",
  "area.priced": "money",
  "area.accepted": "money",
  "area.cancelled": "sending",
  "area.refused": "sending",
  "area.done": "money",
  "voice.added": "sending",
  "voice.deleted": "sending",
  "voice.approved": "sending",
  "voice.refused": "sending",
  "sender.changed": "sending",
  "key.created": "sending",
  "key.changed": "sending",
  "key.on": "sending",
  "key.off": "sending",
  "key.removed": "sending",
  "webhook.changed": "sending",
  "webhook.secret": "sending",
  "webhook.removed": "sending",
  "sending.stopped": "sending",
  "sending.allowed": "sending",
  "platform.stopped": "sending",
  "platform.allowed": "sending",
  "rules.changed": "sending",
  "news.added": "sending",
  "news.ended": "sending",
  "kyc.submitted": "kyc",
  "kyc.opened": "kyc",
  "kyc.nid_seen": "kyc",
  "kyc.approved": "kyc",
  "kyc.sent_back": "kyc",
} satisfies Record<string, ActionGroup>;

export type Action = keyof typeof ACTIONS;

interface Entry {
  action: Action;
  userId: string;
  businessId?: string;
  /** What exactly, only for the list of a Super Admin. Never an NID, a password or a code. */
  note?: string;
  visitor: { ip: string; userAgent: string };
}

/** Writes down who did what. Pass the transaction when the note must only exist together with the change itself. */
export const logActivity = ({ action, userId, businessId, note, visitor }: Entry, db: Tx = prisma) =>
  db.activityLog.create({ data: { action, userId, businessId, note, ipAddress: visitor.ip, userAgent: visitor.userAgent } });
