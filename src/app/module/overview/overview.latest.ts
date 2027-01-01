import { prisma } from "../../lib/prisma.js";
import type { MessageView } from "./overview.interface.js";

const DAYS = 30;

/** Whose messages. For one key also the ones of a test key, which never reach anybody. */
type Whose = { businessId: string; apiKeyId: string } | { businessId: string; isTest: false };

/** What every SMS and every call has */
export const about = { id: true, phone: true, claimedAt: true, campaign: { select: { name: true } }, apiKey: { select: { name: true } } } as const;

interface Row {
  id: string;
  phone: string;
  claimedAt: Date | null;
  campaign: { name: string } | null;
  apiKey: { name: string } | null;
}

export const viewOf = ({ id, phone, claimedAt, campaign, apiKey }: Row) => ({
  id,
  phone,
  at: claimedAt ?? new Date(),
  from: campaign?.name ?? apiKey?.name ?? null,
});

/** The newest SMS and calls that left us, mixed. */
export async function latestOf(whose: Whose, take: number): Promise<MessageView[]> {
  const newest = {
    where: { ...whose, claimedAt: { gte: new Date(Date.now() - DAYS * 86_400_000) } },
    orderBy: [{ claimedAt: "desc" as const }, { id: "desc" as const }],
    take,
  };
  const [sms, calls] = await Promise.all([
    prisma.sms.findMany({ ...newest, select: { ...about, isCode: true, status: true, reply: true } }),
    prisma.call.findMany({ ...newest, select: { ...about, status: true, pressed: true } }),
  ]);
  const views: MessageView[] = [
    ...sms.map(({ isCode, status, reply, ...row }) => ({ ...viewOf(row), kind: isCode ? ("CODE" as const) : ("SMS" as const), status, reply })),
    ...calls.map(({ status, pressed, ...row }) => ({ ...viewOf(row), kind: "CALL" as const, status, pressed })),
  ];
  return views.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take);
}
