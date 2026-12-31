import type { ApiKeyKind } from "../../../generated/prisma/client.js";
import type { MessageView } from "../overview/overview.interface.js";

/** One key on the panel. The key itself is not in here, because we do not have it. */
export interface KeyView {
  id: string;
  name: string;
  kind: ApiKeyKind;
  /** The last four letters */
  ending: string;
  allowedIps: string[];
  dailyLimit: string | null;
  spentToday: string;
  enabled: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface KeyReport {
  /** The last six, this month at the end. `month` looks like 2027-01 */
  months: { month: string; sms: number; calls: number; spent: string }[];
  latest: MessageView[];
}

/** The only time the whole key is shown */
export interface NewKey {
  id: string;
  key: string;
}
