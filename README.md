# Tipun API

The API behind [Tipun](https://github.com/Arifur999/tipun): accounts, login and, later, SMS, voice calls and OTP.

Express 5, TypeScript, Prisma 7, PostgreSQL 18 and Better Auth.

> Work in progress. No SMS or mail supplier is connected yet: messages are written to the terminal, and production refuses to start that way.

## Run it locally

You need Node 22 or newer, pnpm and Docker.

```bash
pnpm install
cp .env.example .env      # then fill in AUTH_SECRET and WEB_APP_KEY, the file says how
pnpm db:up
pnpm migrate
pnpm dev
```

Login codes show up in the terminal.

## Addresses

All under `/api/v1`. Everything in `/auth` needs the header `x-web-key`, which only the website knows.

| Address                      | What it does                                         |
| ---------------------------- | ---------------------------------------------------- |
| `GET /health`                | Says whether the API and its database work           |
| `POST /auth/signup`          | Keeps the form aside and sends a code to the phone   |
| `POST /auth/signup/resend`   | Sends a new code                                     |
| `POST /auth/signup/verify`   | Makes the account and the business, and logs in      |
| `POST /auth/login`           | Checks the password, then sends a code to the phone  |
| `POST /auth/login/resend`    | Sends a new code                                     |
| `POST /auth/login/verify`    | Checks the code and logs in, can remember the device |
| `GET /auth/me`               | The logged-in person and their business              |
| `POST /auth/logout`          | Ends the login on the server                         |
| `POST /auth/email/confirm`   | Confirms the email with the link from the mail       |
| `POST /auth/email/resend`    | Sends that mail again                                |
| `POST /auth/password/forgot` | Mails a link that works for 15 minutes               |
| `POST /auth/password/reset`  | Sets a new password and logs every device out        |

An answer looks like `{ "success": true, "message": "...", "data": { } }`, an error like `{ "success": false, "code": "WRONG_CODE", "message": "...", "errorSource": [], "requestId": "..." }`.

## How login is guarded

- Passwords are at least 12 characters, not easy to guess, and stored as a scrypt hash.
- Every new device needs a code from the phone. Five wrong codes lock this step for 15 minutes.
- Tries are counted in the database per person and per IP address, so more servers do not mean more tries.
- An email works for login and password links only after the link in the mail was opened.
- All strangers together can make us send at most 200 sign up SMS an hour, so nobody can run up the bill.
- Sign up and "forgot password" answer the same for people who have an account and people who do not.
- Sessions live in the database. Logging out, a new password or a suspension ends them at once.

## Licence

All rights reserved, see [LICENSE](./LICENSE).
