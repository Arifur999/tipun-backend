import type { ApiKeyKind } from "../../../generated/prisma/client.js";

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

/** The only time the whole key is shown */
export interface NewKey {
  id: string;
  key: string;
}
