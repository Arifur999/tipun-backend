import type { AccountLevel, BusinessKind, Language, MemberRole, UserRole } from "../../../generated/prisma/client.js";

/** The person on the other side of the website */
export interface Visitor {
  ip: string;
  /** What the limits count: the address, or the /64 it belongs to */
  network: string;
  userAgent: string;
  cookie: string;
}

/** An answer plus the cookies the website has to pass on to the browser */
export interface WithCookies<T> {
  data: T;
  cookies: string[];
}

export interface SignupStarted {
  signupId: string;
}

export interface LoginStep {
  /** "code": the password was right and a code is on its way. "done": this device is remembered, no code needed. */
  step: "code" | "done";
  /** Which phone the code went to, for example 017•••••678 */
  phone?: string;
}

export interface Me {
  id: string;
  name: string;
  /** What they typed at sign up when it is not confirmed yet */
  email: string;
  emailVerified: boolean;
  phone: string;
  role: UserRole;
  language: Language;
  /** Empty for a Super Admin, who belongs to no customer */
  business: { id: string; name: string; kind: BusinessKind; level: AccountLevel; role: MemberRole } | null;
}

/** Someone who belongs to a customer, so there is a balance, a number list and so on to work with */
export type Customer = Me & { business: NonNullable<Me["business"]> };
