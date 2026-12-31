import type { Limit } from "../../lib/throttle.js";

/** How often each step may be tried. Phone limits are apart for sign up and login, so a stranger's sign ups cannot use up your login codes. */
export const LIMITS = {
  signupByIp: { name: "signup:ip", max: 10, minutes: 60 },
  signupSms: { name: "signup:sms", max: 3, minutes: 15 },
  signupSmsPerDay: { name: "signup:sms-day", max: 6, minutes: 24 * 60 },
  loginByIp: { name: "login:ip", max: 30, minutes: 15 },
  loginHere: { name: "login:here", max: 5, minutes: 15 },
  loginAnywhere: { name: "login:anywhere", max: 50, minutes: 60 },
  loginSms: { name: "login:sms", max: 5, minutes: 15 },
  codeByIp: { name: "code:ip", max: 30, minutes: 15 },
  resetByIp: { name: "reset:ip", max: 10, minutes: 60 },
  resetMail: { name: "reset:mail", max: 3, minutes: 60 },
} satisfies Record<string, Limit>;
