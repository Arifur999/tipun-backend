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
  /** The password was right. "code": a code is on its way by SMS. "app": the authenticator app has it. "done": this device is remembered, no code needed. */
  step: "code" | "app" | "done";
  /** Which phone the code went to, for example 017•••••678 */
  phone?: string;
  /** This person needs a code every time, so there is nothing to remember */
  everyTime?: boolean;
}

export interface Me {
  id: string;
  name: string;
  /** What they typed at sign up when it is not confirmed yet */
  email: string;
  emailVerified: boolean;
  /** Takes the place of a confirmed email as soon as the link in the mail is opened */
  newEmail: string | null;
  phone: string;
  role: UserRole;
  language: Language;
  /** Login asks their authenticator app for a code, and never sends one by SMS */
  appOn: boolean;
  /** Empty for a Super Admin, who belongs to no customer */
  business: {
    id: string;
    name: string;
    kind: BusinessKind;
    level: AccountLevel;
    role: MemberRole;
    /** Spend the balance and send to people. Always true for the owner. */
    maySend: boolean;
    /** The name their SMS may go out under, once we have turned it on */
    senderName: string | null;
  } | null;
}

/** A person and the login their browser holds */
export interface Login {
  me: Me;
  sessionId: string;
}

/** Someone who belongs to a customer, so there is a balance, a number list and so on to work with */
export type Customer = Me & { business: NonNullable<Me["business"]> };
