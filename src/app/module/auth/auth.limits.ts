import type { Limit } from "../../lib/throttle.js";

/**
 * How often each step may be tried. "Here" means one person from one network, so a stranger elsewhere cannot use up your tries.
 * Sign up and login SMS are counted apart, so sign ups in your name cannot use up your login codes.
 */
export const LIMITS = {
  signupSmsByIp: { name: "signup:ip", max: 10, minutes: 60 },
  signupSmsByIpPerDay: { name: "signup:ip-day", max: 30, minutes: 24 * 60 },
  signupSmsHere: { name: "signup:here", max: 3, minutes: 15 },
  signupSmsPerDay: { name: "signup:sms-day", max: 10, minutes: 24 * 60 },
  // Anyone can make us send these, and every SMS costs money, so all strangers together have a ceiling too
  strangerSmsPerHour: { name: "strangers:sms-hour", max: 200, minutes: 60, reason: "UNAVAILABLE" },
  strangerSmsPerDay: { name: "strangers:sms-day", max: 1000, minutes: 24 * 60, reason: "UNAVAILABLE" },
  loginByIp: { name: "login:ip", max: 30, minutes: 15 },
  loginHere: { name: "login:here", max: 5, minutes: 15 },
  loginAnywhere: { name: "login:anywhere", max: 50, minutes: 60 },
  loginSms: { name: "login:sms", max: 5, minutes: 15 },
  loginSmsPerDay: { name: "login:sms-day", max: 30, minutes: 24 * 60 },
  loginCode: { name: "login:code", max: 5, minutes: 15, reason: "ACCOUNT_LOCKED" },
  codeByIp: { name: "code:ip", max: 30, minutes: 15 },
  resetByIp: { name: "reset:ip", max: 10, minutes: 60 },
  resetMail: { name: "reset:mail", max: 3, minutes: 60 },
  confirmByIp: { name: "confirm:ip", max: 20, minutes: 60 },
  confirmMail: { name: "confirm:mail", max: 5, minutes: 24 * 60 },
} satisfies Record<string, Limit>;
