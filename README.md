# Tipun API

The API behind [Tipun](https://github.com/Arifur999/tipun): accounts, login and, later, SMS, voice calls and OTP.

Express 5, TypeScript, Prisma 7, PostgreSQL 18 and Better Auth.

> Work in progress. No SMS, mail or payment company is connected yet: messages are written to the terminal, payments are a test page, and production refuses to start that way.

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

All under `/api/v1`. Everything in `/auth`, `/wallet`, `/contacts`, `/campaigns` and `/replies` needs the header `x-web-key`, which only the website knows.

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

## How money is guarded

- A balance changes in one place, `moveMoney()`, in one database statement, together with a line that says why.
- The database refuses a balance below zero, and refuses to change or delete such a line.
- Money is added only when the payment company itself says so, for the exact amount, and only once per payment.
- Payments nobody came back from are checked every five minutes, for a day.

## Licence

All rights reserved, see [LICENSE](./LICENSE).
