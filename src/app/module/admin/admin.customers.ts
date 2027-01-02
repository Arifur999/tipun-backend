import { Prisma, type Business } from "../../../generated/prisma/client.js";
import AppError from "../../errorHelpers/AppError.js";
import { logActivity } from "../../lib/activity.js";
import { inBackground } from "../../lib/background.js";
import { startOfDhakaMonth } from "../../lib/daytime.js";
import { smsText } from "../../lib/messages.js";
import { lowestPrice, OWN_PRICE, SERVICES, usualRate } from "../../lib/prices.js";
import { prisma } from "../../lib/prisma.js";
import { soldSince } from "../../lib/sales.js";
import { sms } from "../../lib/sms.js";
import { countTry } from "../../lib/throttle.js";
import { logOutEverywhere } from "../../lib/trust.js";
import { asTyped, type Paging } from "../../shared/paging.js";
import { toEnglishDigits } from "../../utils/phone.js";
import { forgetApp } from "../account/account.app.js";
import { closeAccount, lastReopen, reopenUntil } from "../account/account.closing.js";
import { requirePassword } from "../account/account.password.js";
import { setStatus } from "../account/account.status.js";
import type { Me, Visitor } from "../auth/auth.interface.js";
import { RunService } from "../campaign/campaign.run.js";
import { openDetails } from "../kyc/kyc.details.js";
import { moveMoney } from "../wallet/wallet.money.js";
import { closedWithMoney, payoutView, refundable, takeOut } from "../wallet/wallet.payout.js";
import type { PayoutInput } from "../wallet/wallet.validation.js";
import { closeFlags } from "../watch/watch.flag.js";
import type { CustomerDetail, CustomerView } from "./admin.interface.js";
import { ADMIN_LIMITS } from "./admin.limits.js";
import type { BalanceInput, CloseInput, OwnPricesInput, SenderInput } from "./admin.validation.js";

const tabs = {
  all: {},
  shops: { kind: "OWN_BUSINESS" },
  companies: { kind: "SOFTWARE_COMPANY" },
  ownprice: { OR: [{ monthFee: { not: null } }, ...SERVICES.map((service) => ({ [OWN_PRICE[service]]: { not: null } }))] },
  suspended: { suspendedAt: { not: null }, closedAt: null },
  closed: { closedAt: { not: null } },
  owed: async () => ({ id: { in: await closedWithMoney() } }),
} satisfies Record<string, Prisma.BusinessWhereInput | (() => Promise<Prisma.BusinessWhereInput>)>;
export const CUSTOMER_TABS = Object.keys(tabs) as [keyof typeof tabs];

/** By name, or by any part of the owner's number */
function matching(find: string): Prisma.BusinessWhereInput {
  if (!find) return {};
  const digits = toEnglishDigits(find).replace(/\D/g, "");
  const byPhone = digits.length >= 4 ? [{ members: { some: { user: { phone: { contains: digits } } } } }] : [];
  return { OR: [{ name: { contains: asTyped(find), mode: "insensitive" } }, ...byPhone] };
}

const spentSince = async (businessIds: string[], from: Date) => {
  const rows = await prisma.$queryRaw<{ businessId: string; spent: Prisma.Decimal }[]>`
    SELECT "businessId", SUM(price) AS spent FROM ${soldSince(from)} WHERE "businessId" = ANY(${businessIds}::uuid[]) GROUP BY 1`;
  return new Map(rows.map(({ businessId, spent }) => [businessId, new Prisma.Decimal(spent)]));
};

async function viewsOf(businesses: Business[]): Promise<CustomerView[]> {
  const [usual, spent] = await Promise.all([
    usualRate("SMS"),
    spentSince(
      businesses.map(({ id }) => id),
      startOfDhakaMonth(),
    ),
  ]);
  return businesses.map(({ id, name, kind, level, balance, smsPrice, suspendedAt, closedAt }) => ({
    ...{ id, name, kind, level, suspendedAt, closedAt },
    balance: balance.toFixed(2),
    spentThisMonth: (spent.get(id) ?? new Prisma.Decimal(0)).toFixed(2),
    smsPrice: (smsPrice ?? usual.sell).toFixed(2),
  }));
}

async function list(tab: keyof typeof tabs, find: string, { take, skip }: Paging) {
  const inTab = tabs[tab];
  const where = { AND: [typeof inTab === "function" ? await inTab() : inTab, matching(find)] };
  const [rows, total] = await Promise.all([
    prisma.business.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take, skip }),
    prisma.business.count({ where }),
  ]);
  return { customers: await viewsOf(rows), total };
}

const OWNER = { where: { role: "OWNER" }, include: { user: { include: { twoFactor: { select: { verified: true } } } } } } as const;

/** The customer with their owner */
export async function findCustomer(id: string) {
  const business = await prisma.business.findUnique({ where: { id }, include: { members: OWNER } });
  const owner = business?.members[0]?.user;
  if (!business || !owner) throw new AppError("NOT_FOUND");
  return { business, owner };
}

async function get(id: string): Promise<CustomerDetail> {
  const { business, owner } = await findCustomer(id);
  const [[view], prices, papers, liveKeys, entries, canGoBack, payout, openCampaigns, team] = await Promise.all([
    viewsOf([business]),
    Promise.all(
      SERVICES.map(async (service) => ({ service, usual: (await usualRate(service)).sell.toFixed(2), own: business[OWN_PRICE[service]]?.toFixed(2) ?? null })),
    ),
    prisma.kycCheck.findUnique({ where: { businessId_step: { businessId: id, step: "PAPERS" }, status: { not: "OPEN" } } }),
    prisma.apiKey.count({ where: { businessId: id, kind: "LIVE", enabled: true } }),
    prisma.walletEntry.findMany({ where: { businessId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 }),
    refundable(id),
    prisma.payout.findFirst({ where: { businessId: id, status: "WAITING" } }),
    prisma.campaign.count({ where: { businessId: id, status: { in: ["REVIEW", "ACTIVE", "PAUSED"] }, settledAt: null } }),
    prisma.businessMember.findMany({ where: { businessId: id, role: "STAFF" }, include: { user: true }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    ...(view as CustomerView),
    createdAt: business.createdAt,
    prices,
    monthFee: business.monthFee?.toFixed(2) ?? null,
    sender: { on: business.senderName, asked: openDetails<"PAPERS">(papers ?? undefined)?.senderName ?? null },
    stoppedAt: business.stoppedAt,
    heldAt: business.heldAt,
    liveKeys,
    refundable: canGoBack.toFixed(2),
    payout: payout && payoutView(payout),
    openCampaigns,
    knownLinks: business.knownLinks,
    erasedAt: business.erasedAt,
    canReopen: !business.closedAt || business.closedAt > lastReopen(),
    reopenUntil: business.closedAt && reopenUntil(business.closedAt),
    owner: {
      name: owner.name,
      phone: owner.oldPhone ?? owner.phone,
      email: owner.emailVerified ? owner.email : (owner.pendingEmail ?? ""),
      emailVerified: owner.emailVerified,
      appOn: owner.twoFactor?.verified ?? false,
    },
    team: team.map(({ user, maySend, createdAt }) => ({ name: user.name, phone: user.oldPhone ?? user.phone, maySend, joinedAt: createdAt })),
    entries: entries.map(({ id: entryId, kind, amount, balanceAfter, createdAt }) => ({
      ...{ id: entryId, kind, createdAt },
      amount: amount.toFixed(2),
      balanceAfter: balanceAfter.toFixed(2),
    })),
  };
}

/** Shuts a customer out: their logins end, their keys stop and their campaigns pause at once. They stay paused until the customer lets them go on. No password, because this can be urgent. Someone who closed the account to get around it is suspended all the same. */
async function suspend(id: string, reason: string, admin: Me, visitor: Visitor) {
  const { owner } = await findCustomer(id);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.business.updateMany({
      where: { id, erasedAt: null, OR: [{ suspendedAt: null }, { closedAt: { not: null } }] },
      data: { suspendedAt: new Date(), closedAt: null },
    });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await setStatus(tx, id, "SUSPENDED");
    await tx.campaign.updateMany({ where: { businessId: id, status: "ACTIVE", settledAt: null }, data: { status: "PAUSED" } });
    await closeFlags(tx, id, { ending: "SUSPENDED", reason });
    await logActivity({ action: "customer.suspended", userId: admin.id, businessId: id, note: reason, visitor }, tx);
  });
  inBackground("SMS about a suspension", () => sms.send(owner.phone, smsText.suspended(owner.language, reason)));
}

/** Lets someone in again who was suspended, or whose account was closed a short while ago. */
async function allow(id: string, password: string, admin: Me, visitor: Visitor) {
  const { owner } = await findCustomer(id);
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.business.updateMany({
      where: { id, suspendedAt: { not: null }, OR: [{ closedAt: null }, { closedAt: { gt: lastReopen() } }] },
      data: { suspendedAt: null, closedAt: null },
    });
    if (count === 0) throw new AppError("ALREADY_DONE");
    await setStatus(tx, id, "ACTIVE");
    await logActivity({ action: "customer.allowed", userId: admin.id, businessId: id, visitor }, tx);
  });
  inBackground("SMS about a suspension", () => sms.send(owner.phone, smsText.allowedAgain(owner.language)));
}

/** Adds or takes money by hand, for example to make up for a mistake of ours. */
async function changeBalance(businessId: string, { id, way, amount, reason, password }: BalanceInput, admin: Me, visitor: Visitor) {
  await findCustomer(businessId);
  await countTry(ADMIN_LIMITS.money, admin.id);
  await requirePassword(password, admin, visitor);
  const change = way === "ADD" ? new Prisma.Decimal(amount) : new Prisma.Decimal(amount).negated();
  await prisma.$transaction(async (tx) => {
    // The same form sent twice has the same id, and the database takes a reference only once
    await moveMoney(tx, { businessId, kind: "ADJUSTMENT", amount: change, reference: `adjustment:${id}` });
    await logActivity({ action: "balance.changed", userId: admin.id, businessId, note: `${change.toFixed(2)}: ${reason}`, visitor }, tx);
  });
}

/** Writes down that a customer wants money back, for someone who wrote to us or cannot log in. It is sent from the list of payouts. */
async function askPayout(businessId: string, { amount, password }: PayoutInput, admin: Me, visitor: Visitor) {
  await findCustomer(businessId);
  await countTry(ADMIN_LIMITS.money, admin.id);
  await requirePassword(password, admin, visitor);
  await takeOut({ businessId, amount, by: admin, visitor });
}

async function cancelCampaigns(businessId: string, admin: Me, visitor: Visitor) {
  await findCustomer(businessId);
  await RunService.cancelAll(businessId, admin, visitor);
}

/** For a customer who asked us to. Someone who is suspended stays suspended, or they could start again with the same number. */
async function close(businessId: string, { reason, password }: CloseInput, admin: Me, visitor: Visitor) {
  await findCustomer(businessId);
  await requirePassword(password, admin, visitor);
  await closeAccount({ businessId, by: admin, reason, visitor });
}

/** Prices and a monthly fee we agreed on with this customer. Null goes back to the usual price, and is no fee. What is already in line keeps its old price. */
async function setOwnPrices(id: string, { password, monthFee, ...prices }: OwnPricesInput, admin: Me, visitor: Visitor) {
  const { business } = await findCustomer(id);
  await countTry(ADMIN_LIMITS.change, admin.id);
  for (const service of SERVICES) {
    const price = prices[service];
    if (price !== null && (await lowestPrice(service)).greaterThan(price)) throw new AppError("PRICE_TOO_LOW");
  }
  await requirePassword(password, admin, visitor);
  const textOf = (price: Prisma.Decimal | string | null) => (price === null ? "-" : new Prisma.Decimal(price).toFixed(2));
  const changes = [
    ...SERVICES.map((service) => ({ service, before: textOf(business[OWN_PRICE[service]]), after: textOf(prices[service]) })),
    { service: "MONTH_FEE", before: textOf(business.monthFee), after: textOf(monthFee) },
  ];
  const changed = changes.filter(({ before, after }) => before !== after);
  const note = changed.map(({ service, before, after }) => `${service} ${before} > ${after}`).join(", ") || undefined;
  await prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id }, data: { monthFee, ...Object.fromEntries(SERVICES.map((service) => [OWN_PRICE[service], prices[service]])) } });
    await logActivity({ action: "price.agreed", userId: admin.id, businessId: id, note, visitor }, tx);
  });
}

/** Lets a customer send SMS under their own name, once the supplier has registered it, or takes the name away again. */
async function setSender(id: string, { senderName, password }: SenderInput, admin: Me, visitor: Visitor) {
  const { business, owner } = await findCustomer(id);
  if (senderName === business.senderName) throw new AppError("ALREADY_DONE");
  // Only the papers show whose name it is
  if (senderName && business.level !== "FULL") throw new AppError("KYC_NEEDED");
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    await tx.business.update({ where: { id }, data: { senderName } });
    await logActivity(
      { action: "sender.changed", userId: admin.id, businessId: id, note: `${business.senderName ?? "-"} > ${senderName ?? "-"}`, visitor },
      tx,
    );
  });
  if (senderName) inBackground("SMS about a sender name", () => sms.send(owner.phone, smsText.senderOn(owner.language, senderName)));
}

/** For someone who lost their phone and their backup codes. Login then sends codes by SMS again, and whoever has the phone is logged out. */
async function turnOffApp(id: string, password: string, admin: Me, visitor: Visitor) {
  const { owner } = await findCustomer(id);
  if (!owner.twoFactor?.verified) throw new AppError("ALREADY_DONE");
  await requirePassword(password, admin, visitor);
  await prisma.$transaction(async (tx) => {
    await forgetApp(owner.id, tx);
    await logOutEverywhere(owner.id, tx);
    await logActivity({ action: "app.off", userId: admin.id, businessId: id, visitor }, tx);
  });
  inBackground("Telling about the app", () => sms.send(owner.phone, smsText.appOff(owner.language)));
}

export const CustomerService = { list, get, suspend, allow, askPayout, cancelCampaigns, close, changeBalance, setOwnPrices, setSender, turnOffApp };
