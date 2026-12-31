# Tipun API

The API behind [Tipun](https://github.com/Arifur999/tipun): accounts, login, SMS campaigns, an SMS and OTP API for the software of customers and, later, voice calls.

Express 5, TypeScript, Prisma 7, PostgreSQL 18 and Better Auth.

> Work in progress. No SMS, mail or payment company is connected yet: messages are written to the terminal, payments are a test page, and production refuses to start that way.

## Run it locally

You need Node 22 or newer, pnpm and Docker.

```bash
pnpm install
cp .env.example .env      # then fill in AUTH_SECRET, WEB_APP_KEY and DATA_KEY, the file says how
pnpm db:up
pnpm migrate
pnpm dev
```

Login codes show up in the terminal.

On Windows, Node 24.15.0 sometimes stops all by itself in the middle of `pnpm test`, without a failed test. Run it again, or use another version. On Linux it does not happen.

## Addresses for the software of customers

All under `/v1`, with the header `Authorization: Bearer sk_live_...` or `sk_test_...`. The website explains them at `/docs`.

| Address               | What it does                                                                  |
| --------------------- | ----------------------------------------------------------------------------- |
| `POST /v1/sms`        | Sends one SMS. The header `Idempotency-Key` keeps a repeat from sending twice |
| `GET /v1/sms/:id`     | What became of it                                                             |
| `POST /v1/otp`        | Makes a code and sends it                                                     |
| `POST /v1/otp/verify` | Says whether a code is right                                                  |
| `GET /v1/balance`     | The balance. With a test key always 100.00                                    |

An error looks like `{ "error": "not_enough_balance", "message": "...", "request_id": "..." }`.

We tell a customer's own server about `sms.sent`, `sms.failed` and `sms.reply`, signed with `X-Signature: t=<seconds>,v1=<HMAC SHA-256 of "<seconds>.<body>">`. Without a 2xx answer we try again after 1, 5, 30, 120, 360 and 720 minutes.

## Addresses for the website

All under `/api/v1`. Everything except `/health` needs the header `x-web-key`, which only the website knows.

| Address                                       | What it does                                                          |
| --------------------------------------------- | --------------------------------------------------------------------- |
| `GET /health`                                 | Says whether the API and its database work                            |
| `POST /auth/signup`                           | Keeps the form aside and sends a code to the phone                    |
| `POST /auth/signup/resend`                    | Sends a new code                                                      |
| `POST /auth/signup/verify`                    | Makes the account and the business, and logs in                       |
| `POST /auth/login`                            | Checks the password, then sends a code to the phone                   |
| `POST /auth/login/resend`                     | Sends a new code                                                      |
| `POST /auth/login/verify`                     | Checks the code and logs in, can remember the device                  |
| `GET /auth/me`                                | The logged-in person and their business                               |
| `POST /auth/logout`                           | Ends the login on the server                                          |
| `POST /auth/email/confirm`                    | Confirms the email with the link from the mail                        |
| `POST /auth/email/resend`                     | Sends that mail again                                                 |
| `POST /auth/password/forgot`                  | Mails a link that works for 15 minutes                                |
| `POST /auth/password/reset`                   | Sets a new password and logs every device out                         |
| `GET /wallet`                                 | The balance and the ways to pay                                       |
| `GET /wallet/entries`                         | Every change of the balance, in pages                                 |
| `GET /wallet/recharges`                       | Past recharges, in pages                                              |
| `POST /wallet/recharges`                      | Starts a recharge and says where to pay                               |
| `GET /wallet/recharges/:id`                   | One recharge, checked with the payment company                        |
| `GET /contacts/lists`                         | The number lists, in pages                                            |
| `POST /contacts/lists`                        | Saves an uploaded list of up to 10,000 people                         |
| `GET /contacts/lists/:id`                     | One list                                                              |
| `DELETE /contacts/lists/:id`                  | Deletes a list with everyone in it                                    |
| `GET /contacts/lists/:id/people`              | The people in it, in pages. `?find=` looks for a name or number       |
| `POST /contacts/lists/:id/people`             | Adds one person                                                       |
| `DELETE /contacts/lists/:id/people/:personId` | Removes one person                                                    |
| `GET /contacts/stopped`                       | Numbers that asked to stop                                            |
| `POST /contacts/stopped`                      | Stops a number for every list                                         |
| `DELETE /contacts/stopped/:id`                | Allows a number again                                                 |
| `GET /campaigns`                              | The campaigns, in pages. `?tab=` is `live`, `next`, `done` or `draft` |
| `POST /campaigns`                             | Saves a draft and says exactly what it costs                          |
| `PUT /campaigns/:id`                          | Changes a draft                                                       |
| `DELETE /campaigns/:id`                       | Deletes a draft                                                       |
| `POST /campaigns/:id/test`                    | Sends the draft to the customer's own phone                           |
| `POST /campaigns/:id/start`                   | Takes the money and starts sending                                    |
| `POST /campaigns/:id/move`                    | Pauses it or lets it go on                                            |
| `POST /campaigns/:id/cancel`                  | Stops it for good and gives back the rest                             |
| `GET /campaigns/:id`                          | One campaign with its results                                         |
| `GET /campaigns/:id/people`                   | What happened with each person, in pages                              |
| `GET /campaigns/:id/everyone`                 | The same for everyone at once, for the Excel file                     |
| `GET /api-keys`                               | The API keys, without the keys themselves                             |
| `POST /api-keys`                              | Makes a key and shows it this one time                                |
| `GET /api-keys/:id`                           | One key                                                               |
| `PUT /api-keys/:id`                           | Changes its name, servers and daily limit                             |
| `POST /api-keys/:id/turn`                     | Turns it on or off                                                    |
| `GET /webhook`                                | Where we tell the customer's server what happened                     |
| `PUT /webhook`                                | Sets that address. The first time it shows the secret                 |
| `DELETE /webhook`                             | Stops telling                                                         |
| `POST /webhook/secret`                        | Makes a new secret. The old one works for 24 more hours               |
| `POST /webhook/test`                          | Sends a test message and says how the server answered                 |
| `GET /kyc`                                    | How far the identity check is                                         |
| `PUT /kyc/:step/files/:kind`                  | Saves one photo or PDF. The file is the whole body, up to 2.5 MB      |
| `POST /kyc/:step`                             | Hands a step in to be checked: `IDENTITY` or `PAPERS`                 |
| `POST /kyc/:step/back`                        | Takes it back to change something                                     |
| `GET /account`                                | How this person logs in and on which devices                          |
| `POST /account/password`                      | A new password. Logs every other device out                           |
| `POST /account/email`                         | Another email. It works after its link was opened                     |
| `DELETE /account/devices/:id`                 | Logs one other device out, without the id all of them                 |
| `POST /account/app`                           | Makes a secret for an authenticator app, `/confirm` turns it on       |
| `POST /account/app/off`                       | Back to login codes by SMS                                            |
| `POST /account/app/backup-codes`              | Ten new codes for a lost phone                                        |
| `GET /safety`                                 | Whether sending is stopped, and what may be spent in a day            |
| `POST /safety/stop`                           | Stops everything at once. `/allow` lets it go on                      |
| `PUT /safety/limit`                           | The most to spend in a day                                            |
| `GET /safety/activity`                        | Who did what, and from where                                          |
| `GET /replies/:code`                          | The page behind the link in an SMS                                    |
| `POST /replies/:code`                         | Takes the answer of the person who got the SMS                        |

An answer looks like `{ "success": true, "message": "...", "data": { } }`, an error like `{ "success": false, "code": "WRONG_CODE", "message": "...", "errorSource": [], "requestId": "..." }`.

## How login is guarded

- Passwords are at least 12 characters, not easy to guess, and stored as a scrypt hash.
- Every new device needs a code from the phone. Five wrong codes lock this step for 15 minutes.
- Tries are counted in the database per person and per IP address, so more servers do not mean more tries.
- An email works for login and password links only after the link in the mail was opened.
- All strangers together can make us send at most 200 sign up SMS an hour, so nobody can run up the bill.
- Sign up and "forgot password" answer the same for people who have an account and people who do not.
- Sessions live in the database. Logging out, a new password or a suspension ends them at once.

## How API keys are guarded

- Only a hash of a key is stored. A lost key cannot be shown again, only replaced.
- A live key works from 1 to 10 IP addresses its owner names, and spends at most its daily limit. Requests at the same moment cannot get past it.
- A test key sends nothing and costs nothing. Its code is always `123456`, and numbers ending in 0000 fail.
- One phone gets at most 5 codes in 10 minutes and 20 a day from one customer. A code allows five tries in five minutes.
- Test keys work from anywhere, so they have limits of their own and never see the real balance. A lost one cannot stop real SMS.
- An SMS that could not leave within 5 minutes is not sent any more, and its money goes back.
- Webhooks go only to public addresses. The address is checked again at the moment of connecting, and redirects are not followed.
- Webhook secrets are encrypted with AES-256-GCM.

## How identity papers are guarded

- NID numbers and files are encrypted with AES-256-GCM before they reach the database, with a key that is not in it.
- Nobody can download a file again through the website, not even its owner. A stolen login does not give away an NID.
- The API looks at the file itself. Only real JPG, PNG and PDF files are kept.
- A Super Admin who opens a paper is written down first, with the time.
- Papers nobody handed in are deleted after 90 days.
- Before the NID is approved there are no recharges, live keys or campaigns. Before the business papers are approved a day has 1,000 SMS.

## How money is guarded

- A balance changes in one place, `moveMoney()`, in one database statement, together with a line that says why.
- The database refuses a balance below zero, and refuses to change or delete such a line.
- Money is added only when the payment company itself says so, for the exact amount, and only once per payment.
- Payments nobody came back from are checked every five minutes, for a day.

## Licence

All rights reserved, see [LICENSE](./LICENSE).
