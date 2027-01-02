import type { Limit } from "../../lib/throttle.js";

export const TEAM_LIMITS = {
  /** Every invite is an SMS we pay for, to a number the owner types. Counted per customer. */
  invite: { name: "team:invite", max: 10, minutes: 24 * 60 },
  /** The same number, whoever invites it */
  invitePhone: { name: "team:invite-phone", max: 3, minutes: 24 * 60 },
  joinByIp: { name: "team:join-ip", max: 20, minutes: 60 },
} satisfies Record<string, Limit>;
