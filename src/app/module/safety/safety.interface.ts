import type { Action } from "../../lib/activity.js";

export interface SafetyView {
  /** Since when nothing goes out. Null when everything runs. */
  stoppedAt: Date | null;
  /** We stopped the sending of every customer, so theirs waits as well */
  stoppedByUs: boolean;
  dailyLimit: string | null;
  spentToday: string;
}

export interface ActivityView {
  id: string;
  action: Action;
  /** UNKNOWN is someone who tried to get in. TIPUN is one of us. TEAM is someone else who works in this account. */
  by: "YOU" | "TEAM" | "TIPUN" | "UNKNOWN";
  /** Who of the team. Empty for everyone else. */
  name: string | null;
  /** Where from. Empty for what we did. */
  ip: string | null;
  userAgent: string | null;
  at: Date;
}
