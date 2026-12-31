import { prisma, type Tx } from "./prisma.js";

export type Action =
  | "account.created"
  | "login"
  | "login.blocked"
  | "login.code_blocked"
  | "logout"
  | "device.logged_out"
  | "password.changed"
  | "email.changed"
  | "email.confirmed"
  | "app.on"
  | "app.off"
  | "app.new_codes"
  | "recharge.started"
  | "list.saved"
  | "list.deleted"
  | "number.stopped"
  | "number.allowed"
  | "campaign.started"
  | "campaign.cancelled"
  | "key.created"
  | "key.changed"
  | "key.on"
  | "key.off"
  | "webhook.changed"
  | "webhook.secret"
  | "webhook.removed"
  | "sending.stopped"
  | "sending.allowed"
  | "limit.changed"
  | "kyc.submitted"
  | "kyc.opened"
  | "kyc.approved"
  | "kyc.sent_back";

interface Entry {
  action: Action;
  userId: string;
  businessId?: string;
  visitor: { ip: string; userAgent: string };
}

/** Writes down who did what. Pass the transaction when the note must only exist together with the change itself. */
export const logActivity = ({ action, userId, businessId, visitor }: Entry, db: Tx = prisma) =>
  db.activityLog.create({ data: { action, userId, businessId, ipAddress: visitor.ip, userAgent: visitor.userAgent } });
