import type { Sms, SmsReply } from "../../../generated/prisma/client.js";
import type { Tx } from "../../lib/prisma.js";
import { refOf } from "../sms/sms.ref.js";
import { tell } from "../webhook/webhook.events.js";

type Asked = Pick<Sms, "id" | "businessId" | "phone" | "isTest">;

/** Writes down what someone answered, through the link or in a call. The last answer counts, and nobody has to call them any more. */
export async function saveReply(tx: Tx, sms: Asked, reply: SmsReply) {
  await tx.sms.update({ where: { id: sms.id }, data: { reply, repliedAt: new Date() } });
  await tx.call.updateMany({ where: { smsId: sms.id, status: "QUEUED" }, data: { status: "NOT_NEEDED" } });
  await tell(tx, sms.businessId, "sms.reply", { id: refOf("sms", sms), to: sms.phone.slice(3), answer: reply.toLowerCase() });
}

/** No more campaigns from this customer. Only the person can undo it, so the customer cannot put them back. */
export async function stopPerson(tx: Tx, { id, businessId, phone }: Asked) {
  await tx.stoppedNumber.upsert({
    where: { businessId_phone: { businessId, phone } },
    create: { businessId, phone, byThemself: true },
    update: { byThemself: true },
  });
  await tx.call.updateMany({ where: { smsId: id, status: "QUEUED" }, data: { status: "STOPPED" } });
}
