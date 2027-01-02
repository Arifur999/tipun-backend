import status from "http-status";

/** Every reason the website may have to explain. It turns the code into Bangla or English, so the words never live here. */
const REASONS = {
  VALIDATION_FAILED: [status.BAD_REQUEST, "Some fields are not right"],
  BAD_REQUEST: [status.BAD_REQUEST, "The request could not be read"],
  NOT_LOGGED_IN: [status.UNAUTHORIZED, "Log in first"],
  WEBSITE_ONLY: [status.UNAUTHORIZED, "Only the Tipun website can use this address"],
  WRONG_LOGIN: [status.UNAUTHORIZED, "The number, email or password is not right"],
  WRONG_PASSWORD: [status.BAD_REQUEST, "The password is not right"],
  WRONG_CODE: [status.UNAUTHORIZED, "The code is not right"],
  CODE_EXPIRED: [status.BAD_REQUEST, "The code has expired, ask for a new one"],
  STEP_EXPIRED: [status.BAD_REQUEST, "This took too long, start again"],
  LINK_EXPIRED: [status.BAD_REQUEST, "The link has expired or was already used"],
  WEAK_PASSWORD: [status.BAD_REQUEST, "The password is too easy to guess"],
  EMAIL_TAKEN: [status.CONFLICT, "This email already has an account"],
  PHONE_TAKEN: [status.CONFLICT, "This number already has an account"],
  ALREADY_EXISTS: [status.CONFLICT, "This record already exists"],
  ACCOUNT_LOCKED: [status.TOO_MANY_REQUESTS, "Too many wrong codes, wait 15 minutes"],
  TOO_MANY_TRIES: [status.TOO_MANY_REQUESTS, "Too many tries, wait a little"],
  ACCOUNT_SUSPENDED: [status.FORBIDDEN, "This account is suspended"],
  NOT_ALLOWED: [status.FORBIDDEN, "You are not allowed to do this"],
  OWNER_ONLY: [status.FORBIDDEN, "Only the owner of this account can do this"],
  MAY_NOT_SEND: [status.FORBIDDEN, "The owner of this account has not allowed you to send"],
  TEAM_FULL: [status.CONFLICT, "There are as many people in this team as fit in"],
  NOT_FOUND: [status.NOT_FOUND, "Not found"],
  EMAIL_NOT_CONFIRMED: [status.FORBIDDEN, "Open the link in the mail we sent first"],
  KYC_NEEDED: [status.FORBIDDEN, "We have to check your identity first"],
  KYC_CLOSED: [status.CONFLICT, "These papers cannot be changed now"],
  FILES_MISSING: [status.BAD_REQUEST, "Some papers are missing"],
  FILE_NOT_RIGHT: [status.BAD_REQUEST, "The file has to be a JPG, a PNG or a PDF"],
  VOICE_NOT_RIGHT: [status.BAD_REQUEST, "The recording has to be a phone-quality WAV file of 2 to 45 seconds"],
  VOICES_FULL: [status.CONFLICT, "There are too many recordings, delete an old one first"],
  VOICE_NOT_READY: [status.UNPROCESSABLE_ENTITY, "There is no approved recording with this name"],
  CALLS_OFF: [status.SERVICE_UNAVAILABLE, "Calls are not available yet"],
  NIGHT: [status.FORBIDDEN, "Calls go out only from 9 AM to 9 PM in Bangladesh"],
  PERSON_STOPPED: [status.UNPROCESSABLE_ENTITY, "This person asked to get nothing more from this business"],
  CALL_LIMIT: [status.PAYMENT_REQUIRED, "This account can make 1,000 calls a day until its business papers are checked"],
  VOICE_IN_USE: [status.CONFLICT, "A campaign or a call still needs this recording"],
  SMS_LIMIT: [status.PAYMENT_REQUIRED, "This account can send 1,000 SMS a day until its business papers are checked"],
  SPEND_LIMIT: [status.PAYMENT_REQUIRED, "This account has spent its own limit for today"],
  SENDING_STOPPED: [status.FORBIDDEN, "All sending is stopped on the Security page"],
  APP_NEEDED: [status.FORBIDDEN, "Set up an authenticator app first"],
  APP_ALREADY_ON: [status.CONFLICT, "An authenticator app is already set up"],
  NOT_ENOUGH_BALANCE: [status.PAYMENT_REQUIRED, "The balance is too low"],
  PRICE_CHANGED: [status.CONFLICT, "The campaign costs more now, look at the price again"],
  START_PASSED: [status.CONFLICT, "The time it should start has passed, pick a new one"],
  OFFER_CHANGED: [status.CONFLICT, "This offer is over or has changed, look at the order again"],
  TOO_MANY_REACHED: [status.BAD_REQUEST, "These are more people than the customer paid for"],
  NOBODY_LEFT: [status.CONFLICT, "Nobody in this list can get the SMS"],
  SENDER_NOT_ON: [status.FORBIDDEN, "This sender name is not turned on for your account"],
  LIST_FULL: [status.CONFLICT, "One list holds 10,000 people"],
  LISTS_FULL: [status.CONFLICT, "There is no room for more people, delete an old list first"],
  KEYS_FULL: [status.CONFLICT, "There are too many API keys"],
  SECRET_JUST_CHANGED: [status.CONFLICT, "The old webhook secret still works, change it again tomorrow"],
  KEY_WRONG: [status.UNAUTHORIZED, "The API key is wrong or turned off"],
  IP_NOT_ALLOWED: [status.FORBIDDEN, "This key does not work from this IP address"],
  DAILY_LIMIT: [status.PAYMENT_REQUIRED, "This key has spent its limit for today"],
  ONCE_KEY_REUSED: [status.UNPROCESSABLE_ENTITY, "This Idempotency-Key was already used for a different request"],
  SMS_NOT_SENT: [status.BAD_GATEWAY, "The SMS could not be sent"],
  TEXT_NOT_ALLOWED: [status.UNPROCESSABLE_ENTITY, "This text looks like a scam. Shortened links, and prizes that ask for a link or a PIN, are not allowed"],
  TEXT_HARMFUL: [status.UNPROCESSABLE_ENTITY, "This text threatens or abuses someone, so it does not go out. If it happens again, the account can be banned"],
  SENDING_HELD: [status.FORBIDDEN, "Nothing can be sent from this account, because it tried several times to send texts that are not allowed"],
  ALREADY_DONE: [status.CONFLICT, "Someone has already taken care of this"],
  PAYOUT_WAITING: [status.CONFLICT, "Some of this money is already on its way back"],
  PAYOUT_TOO_HIGH: [status.BAD_REQUEST, "Only money that was paid in and not spent can go back"],
  FEE_TOO_HIGH: [status.BAD_REQUEST, "The fee is more than the money that goes back"],
  STILL_BUSY: [status.CONFLICT, "Something in this account is not finished yet"],
  MONEY_LEFT: [status.CONFLICT, "There is money in this account that has to go back first"],
  PAYMENT_USED: [status.CONFLICT, "This bank payment was already counted for another recharge"],
  PRICE_TOO_LOW: [status.BAD_REQUEST, "This price is lower than what the supplier takes"],
  OWN_PRICE_TOO_LOW: [status.CONFLICT, "A customer has a price of their own that is lower than this buying price, change that one first"],
  SENDING_PAUSED: [status.SERVICE_UNAVAILABLE, "We stopped all sending for a short time, try again later"],
  UNAVAILABLE: [status.SERVICE_UNAVAILABLE, "The service is not available right now"],
  SOMETHING_WRONG: [status.INTERNAL_SERVER_ERROR, "Something went wrong"],
} as const;

export type ErrorCode = keyof typeof REASONS;

class AppError extends Error {
  readonly statusCode: number;

  constructor(
    readonly code: ErrorCode,
    /** Seconds until another try makes sense */
    readonly retryAfter?: number,
    /** Says more than the usual words, for developers who read our answer */
    detail?: string,
  ) {
    const [statusCode, message] = REASONS[code];
    super(detail ?? message);
    this.statusCode = statusCode;
  }
}

export default AppError;
