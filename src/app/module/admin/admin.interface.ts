import type { AccountLevel, BusinessKind, PaidService, UserRole, WalletEntryKind } from "../../../generated/prisma/client.js";
import type { Action } from "../../lib/activity.js";
import type { Work } from "../../lib/messages.js";
import type { PayoutView } from "../wallet/wallet.interface.js";

/** Taka as text with both paisa digits */
type Taka = string;

export interface DayView {
  /** 2027-01-31 in Bangladesh */
  day: string;
  sms: number;
  /** The ones somebody picked up */
  calls: number;
  sales: Taka;
  cost: Taka;
  profit: Taka;
}

export interface TodayView {
  /** Since when nobody's SMS go out. Null when everything runs. */
  stoppedAt: Date | null;
  /** The last seven days, today last */
  days: DayView[];
  /** True until someone filled in what the supplier takes. Then "profit" is only the sales. */
  costUnknown: boolean;
  /** Who spent the most today */
  top: { id: string; name: string; kind: BusinessKind; spent: Taka }[];
  waiting: Record<Work, number> & { oldestKyc: Date | null };
  /** True while nobody can open an account, because strangers asked for too many codes */
  signupsFull: boolean;
}

export interface CustomerView {
  id: string;
  name: string;
  kind: BusinessKind;
  level: AccountLevel;
  balance: Taka;
  spentThisMonth: Taka;
  /** What one SMS costs them */
  smsPrice: Taka;
  suspendedAt: Date | null;
  /** Closed by the customer, or for them. Then `suspendedAt` is set as well. */
  closedAt: Date | null;
}

export interface CustomerDetail extends CustomerView {
  createdAt: Date;
  /** The usual price of each service, and the one we agreed on with them */
  prices: { service: PaidService; usual: Taka; own: Taka | null }[];
  /** For every month in which they send something */
  monthFee: Taka | null;
  /** The name their SMS may go out under, and the one they asked for with their papers */
  sender: { on: string | null; asked: string | null };
  stoppedAt: Date | null;
  /** Nothing goes out, because they tried too often to send something that is not allowed */
  heldAt: Date | null;
  liveKeys: number;
  /** How much of the balance can go back to them */
  refundable: Taka;
  /** Money that waits to be sent back */
  payout: PayoutView | null;
  /** Campaigns that are not over, with money set aside for them */
  openCampaigns: number;
  /** Links one of us has looked at. Campaigns with them go out without waiting. */
  knownLinks: string[];
  /** What the account held was deleted. Only its lines about money and its log are left. */
  erasedAt: Date | null;
  /** False once it was closed too long ago */
  canReopen: boolean;
  /** Until when a closed account can be opened again. What it held is deleted after that. */
  reopenUntil: Date | null;
  owner: { name: string; phone: string; email: string; emailVerified: boolean; appOn: boolean };
  /** Who else can log in to this account */
  team: { name: string; phone: string; maySend: boolean; joinedAt: Date }[];
  /** The last changes of the balance */
  entries: { id: string; kind: WalletEntryKind; amount: Taka; balanceAfter: Taka; createdAt: Date }[];
}

interface RateView {
  sell: Taka;
  /** Up to four digits behind the dot, because suppliers count that fine */
  buy: string;
}

export interface PriceView {
  service: PaidService;
  now: RateView;
  /** What starts later, usually at midnight */
  next: (RateView & { startsAt: Date }) | null;
}

export interface LogView {
  id: string;
  action: Action;
  note: string | null;
  who: { name: string; role: UserRole } | null;
  business: { id: string; name: string } | null;
  ip: string | null;
  at: Date;
}
