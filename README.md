# Tipun API

The API behind [Tipun](https://github.com/Arifur999/tipun): accounts, login, SMS campaigns that call whoever does not answer, and an SMS, OTP and call API for the software of customers.

Express 5, TypeScript, Prisma 7, PostgreSQL 18 and Better Auth.

> Work in progress. No SMS, call, mail or payment company is connected yet: messages and calls are written to the terminal, payments are a test page, and production refuses to start that way.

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

A Super Admin is made on the server and nowhere else:

```bash
pnpm make-admin                      # asks for a name, a number, an email and a password
node dist/scripts/makeAdmin.js       # the same on a server that only has the build
```

They log in like everyone else, and the panel first makes them set up an authenticator app. When the phone and the backup codes are both lost, only this gets them back in:

```bash
pnpm admin-app-off                   # asks for the number, then login codes come by SMS again
node dist/scripts/turnOffApp.js      # the same on a server that only has the build
```

On Windows, Node 24.15.0 sometimes stops all by itself in the middle of `pnpm test`, without a failed test. Run it again, or use another version. On Linux it does not happen.

## Addresses for the software of customers

All under `/v1`, with the header `Authorization: Bearer sk_live_...` or `sk_test_...`. The website explains them at `/docs`.

| Address               | What it does                                                                            |
| --------------------- | --------------------------------------------------------------------------------------- |
| `POST /v1/sms`        | Sends one SMS. The header `Idempotency-Key` keeps a repeat from sending twice           |
| `GET /v1/sms/:id`     | What became of it                                                                       |
| `POST /v1/otp`        | Makes a code and sends it                                                               |
| `POST /v1/otp/verify` | Says whether a code is right                                                            |
| `POST /v1/calls`      | Plays an approved recording to one person and listens for a key. Only from 9 AM to 9 PM |
| `GET /v1/calls/:id`   | Whether somebody picked up, and which key they pressed                                  |
| `GET /v1/balance`     | The balance. With a test key always 100.00                                              |

An error looks like `{ "error": "not_enough_balance", "message": "...", "request_id": "..." }`.

We tell a customer's own server about `sms.sent`, `sms.failed`, `sms.reply` and `call.ended`, signed with `X-Signature: t=<seconds>,v1=<HMAC SHA-256 of "<seconds>.<body>">`. Without a 2xx answer we try again after 1, 5, 30, 120, 360 and 720 minutes.

## Addresses for the website

All under `/api/v1`. Everything except `/health` needs the header `x-web-key`, which only the website knows.

| Address                                       | What it does                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /health`                                 | Says whether the API and its database work                                                                |
| `POST /auth/signup`                           | Keeps the form aside and sends a code to the phone                                                        |
| `POST /auth/signup/resend`                    | Sends a new code                                                                                          |
| `POST /auth/signup/verify`                    | Makes the account and the business, and logs in                                                           |
| `POST /auth/login`                            | Checks the password, then sends a code to the phone                                                       |
| `POST /auth/login/resend`                     | Sends a new code                                                                                          |
| `POST /auth/login/verify`                     | Checks the code and logs in, can remember the device                                                      |
| `GET /auth/me`                                | The logged-in person and their business                                                                   |
| `POST /auth/logout`                           | Ends the login on the server                                                                              |
| `POST /auth/email/confirm`                    | Confirms the email with the link from the mail                                                            |
| `POST /auth/email/resend`                     | Sends that mail again                                                                                     |
| `POST /auth/password/forgot`                  | Mails a link that works for 15 minutes                                                                    |
| `POST /auth/password/reset`                   | Sets a new password and logs every device out                                                             |
| `POST /auth/invite`                           | Who a team invite is from. `/join` makes the login and logs in                                            |
| `GET /wallet`                                 | The balance and the ways to pay                                                                           |
| `PUT /wallet/low-balance`                     | Below this balance the owner gets an SMS. Null is never                                                   |
| `GET /wallet/entries`                         | Every change of the balance, in pages                                                                     |
| `GET /wallet/recharges`                       | Past recharges, in pages                                                                                  |
| `POST /wallet/recharges`                      | Starts a recharge and says where to pay                                                                   |
| `GET /wallet/recharges/:id`                   | One recharge, checked with the payment company                                                            |
| `POST /wallet/recharges/:id/cancel`           | Cancels one that was not paid                                                                             |
| `GET /wallet/payouts`                         | Money asked back before, in pages                                                                         |
| `POST /wallet/payouts`                        | Asks money back that was paid in and not spent, with the password                                         |
| `GET /contacts/lists`                         | The number lists, in pages                                                                                |
| `POST /contacts/lists`                        | Saves an uploaded list of up to 10,000 people                                                             |
| `GET /contacts/lists/:id`                     | One list                                                                                                  |
| `DELETE /contacts/lists/:id`                  | Deletes a list with everyone in it                                                                        |
| `PUT /contacts/lists/:id`                     | Another name for it                                                                                       |
| `POST /contacts/lists/:id/people/many`        | Adds everyone from a file to it                                                                           |
| `GET /contacts/lists/:id/people`              | The people in it, in pages. `?find=` looks for a name or number                                           |
| `POST /contacts/lists/:id/people`             | Adds one person                                                                                           |
| `DELETE /contacts/lists/:id/people/:personId` | Removes one person                                                                                        |
| `GET /contacts/stopped`                       | Numbers that asked to stop                                                                                |
| `POST /contacts/stopped`                      | Stops a number for every list                                                                             |
| `DELETE /contacts/stopped/:id`                | Allows a number again                                                                                     |
| `GET /voices`                                 | The recordings for calls                                                                                  |
| `POST /voices?name=`                          | Saves a recording: the body is a WAV file of phone quality                                                |
| `GET /voices/:id/sound`                       | Plays one                                                                                                 |
| `DELETE /voices/:id`                          | Deletes one that nothing needs any more                                                                   |
| `GET /campaigns`                              | The campaigns, in pages. `?tab=` is `live`, `next`, `done` or `draft`                                     |
| `POST /campaigns`                             | Saves a draft and says exactly what it costs                                                              |
| `PUT /campaigns/:id`                          | Changes a draft                                                                                           |
| `DELETE /campaigns/:id`                       | Deletes a draft                                                                                           |
| `POST /campaigns/:id/test`                    | Sends the draft to the customer's own phone                                                               |
| `POST /campaigns/:id/start`                   | Takes the money and starts sending                                                                        |
| `POST /campaigns/:id/move`                    | Pauses it or lets it go on                                                                                |
| `POST /campaigns/:id/cancel`                  | Stops it for good and gives back the rest                                                                 |
| `GET /campaigns/:id`                          | One campaign with its results                                                                             |
| `GET /campaigns/:id/people`                   | What happened with each person, in pages                                                                  |
| `GET /campaigns/:id/everyone`                 | The same for everyone at once, for the Excel file                                                         |
| `GET /areas`                                  | Orders for SMS or calls to people in one area, in pages                                                   |
| `POST /areas`                                 | Asks what it would cost. Takes no money                                                                   |
| `POST /areas/:id/accept`                      | Says yes to the price on the screen and sets the money aside. `/cancel` before that                       |
| `GET /api-keys`                               | The API keys, without the keys themselves                                                                 |
| `POST /api-keys`                              | Makes a key and shows it this one time. A live key needs the password                                     |
| `GET /api-keys/:id`                           | One key                                                                                                   |
| `PUT /api-keys/:id`                           | Changes its name, servers and daily limit. A live key needs the password                                  |
| `POST /api-keys/:id/turn`                     | Turns it on or off. Turning a live key on needs the password                                              |
| `DELETE /api-keys/:id`                        | Takes a key off the list for good                                                                         |
| `GET /webhook`                                | Where we tell the customer's server what happened                                                         |
| `PUT /webhook`                                | Sets that address, with the password. The first time it shows the secret                                  |
| `DELETE /webhook`                             | Stops telling                                                                                             |
| `POST /webhook/secret`                        | Makes a new secret, with the password. The old one works for 24 more hours                                |
| `POST /webhook/test`                          | Sends a test message and says how the server answered                                                     |
| `GET /webhook/missed`                         | Messages their server did not take, in pages. `POST /webhook/missed/again` sends one or all of them again |
| `GET /kyc`                                    | How far the identity check is                                                                             |
| `PUT /kyc/:step/files/:kind`                  | Saves one photo or PDF. The file is the whole body, up to 2.5 MB                                          |
| `POST /kyc/:step`                             | Hands a step in to be checked: `IDENTITY` or `PAPERS`                                                     |
| `POST /kyc/:step/back`                        | Takes it back to change something                                                                         |
| `GET /account`                                | How this person logs in and on which devices                                                              |
| `POST /account/password`                      | A new password. Logs every other device out                                                               |
| `POST /account/email`                         | Another email. It works after its link was opened                                                         |
| `DELETE /account/devices/:id`                 | Logs one other device out, without the id all of them                                                     |
| `POST /account/app`                           | Makes a secret for an authenticator app, `/confirm` turns it on                                           |
| `POST /account/app/off`                       | Back to login codes by SMS                                                                                |
| `POST /account/app/backup-codes`              | Ten new codes for a lost phone                                                                            |
| `POST /account/close`                         | Closes the account, with the password. Its data is deleted 30 days later                                  |
| `GET /safety`                                 | Whether sending is stopped, and what may be spent in a day                                                |
| `POST /safety/stop`                           | Stops everything at once. `/allow` lets it go on                                                          |
| `PUT /safety/limit`                           | The most to spend in a day                                                                                |
| `GET /safety/activity`                        | Who did what, and from where                                                                              |
| `GET /safety/warning`                         | The last thing we did not let through, for seven days                                                     |
| `GET /sent`                                   | SMS, codes and calls that went out, by day, kind or number                                                |
| `GET /news`                                   | Our notices that are on now. `/:id/close` hides one for this person                                       |
| `GET /team`                                   | Who works in this account, and who was invited                                                            |
| `POST /team/invites`                          | Sends someone a link to join, with the password. `DELETE` takes it back                                   |
| `POST /team/members/:id/allow`                | Lets someone send, with the password. `/stop` ends that, `DELETE` removes them                            |
| `GET /replies/:code`                          | The page behind the link in an SMS                                                                        |
| `POST /replies/:code`                         | Takes the answer of the person who got the SMS                                                            |

### For a Super Admin

These need the role and an authenticator app. What moves money, approves identity papers, opens something again or decides about a flagged customer also needs the password.

| Address                                  | What it does                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `GET /admin/today`                       | Sales, cost and profit of seven days, and what waits for a look                               |
| `POST /admin/stop`                       | Stops the sending of every customer at once. `/allow` lets it go on                           |
| `GET /admin/kyc`                         | Papers to check, the oldest first. `/:id` shows one step                                      |
| `POST /admin/kyc/:id/nid`                | The whole NID number                                                                          |
| `GET /admin/kyc/:id/files/:kind`         | One photo or PDF                                                                              |
| `POST /admin/kyc/:id/approve`            | Approves, with the password. `/send-back` gives the reason                                    |
| `GET /admin/recharges`                   | Bank transfers, and payments of another amount. `?tab=all&find=` looks through every recharge |
| `POST /admin/recharges/:id/accept`       | Adds what really arrived. `/close` when nothing did                                           |
| `GET /admin/payouts`                     | Money customers want back, with the payments it came in with                                  |
| `POST /admin/payouts/:id/send`           | Writes down that it was sent. `/refuse` puts it back on the balance                           |
| `GET /admin/campaigns`                   | Campaigns that look like spam                                                                 |
| `POST /admin/campaigns/:id/release`      | Lets one go out. `/refuse` gives the money back                                               |
| `GET /admin/voices`                      | Recordings nobody has listened to yet, or `?tab=approved`. `/:id/sound` plays one             |
| `POST /admin/voices/:id/approve`         | Lets it be used in calls. `/refuse` sends the reason, also for an approved one                |
| `GET /admin/areas`                       | Orders by area: `?tab=asked`, `accepted`, `priced` or `done`                                  |
| `POST /admin/areas/:id/offer`            | Tells the customer the price. `/refuse` says no and gives all money back                      |
| `POST /admin/areas/:id/finish`           | How many people it really reached. The rest of the money goes back                            |
| `GET /admin/watch`                       | Customers who tried to send threats, abuse or scams, or `?tab=done`                           |
| `GET /admin/sent?find=`                  | Who sent something to this number. Written in the log                                         |
| `POST /admin/watch/:id/fine`             | Nothing was wrong. `/warn` sends a warning. Both turn their sending on again                  |
| `PUT /admin/rules`                       | Switches off what holds a campaign back                                                       |
| `GET /admin/customers`                   | Everyone, by name or number. `/:id` shows one                                                 |
| `POST /admin/customers/:id/suspend`      | Shuts a customer out at once. `/allow` lets them in again                                     |
| `POST /admin/customers/:id/balance`      | Adds or takes up to 10,000 taka by hand                                                       |
| `POST /admin/customers/:id/payout`       | Asks money back for a customer who cannot do it themselves                                    |
| `POST /admin/customers/:id/close`        | Closes the account for a customer. `/campaigns/cancel` stops what they have going             |
| `PUT /admin/customers/:id/phone`         | Another mobile number, with the password. `/name` and `/email` work the same                  |
| `PUT /admin/customers/:id/prices`        | Prices and a monthly fee of their own                                                         |
| `PUT /admin/customers/:id/sender`        | The name their SMS may go out under                                                           |
| `GET /admin/customers/:id/messages`      | The texts they sent in the last 30 days, without numbers and codes                            |
| `POST /admin/customers/:id/links/forget` | Campaigns with this link are held again                                                       |
| `POST /admin/customers/:id/app-off`      | For someone who lost their authenticator app                                                  |
| `PUT /admin/prices`                      | New prices for everyone, from the next midnight in Bangladesh                                 |
| `GET /admin/news`                        | Notices to customers. `POST` writes one, `/:id/end` takes it away                             |
| `GET /admin/log`                         | Who did what, when and from where                                                             |
| `GET /admin/log/file`                    | The newest 5,000 of them, for the Excel file                                                  |

An answer looks like `{ "success": true, "message": "...", "data": { } }`, an error like `{ "success": false, "code": "WRONG_CODE", "message": "...", "errorSource": [], "requestId": "..." }`.

## How login is guarded

- Passwords are at least 12 characters, not easy to guess, and stored as a scrypt hash.
- Every new device needs a code from the phone. Five wrong codes lock this step for 15 minutes.
- Tries are counted in the database per person and per IP address, so more servers do not mean more tries.
- An email works for login and password links only after the link in the mail was opened.
- All strangers together can make us send at most 200 sign up SMS an hour, so nobody can run up the bill.
- Sign up and "forgot password" answer the same for people who have an account and people who do not.
- A Super Admin always needs an authenticator app, and their browser is never remembered.
- Links in mails carry their token behind a `#`, so it never reaches a server log.
- Sessions live in the database. Logging out, a new password or a suspension ends them at once.

## How API keys are guarded

- Only a hash of a key is stored. A lost key cannot be shown again, only replaced.
- A live key works from 1 to 10 IP addresses its owner names, and spends at most its daily limit. Requests at the same moment cannot get past it.
- A stolen login is not enough for a live key or the webhook. Making, changing or turning on one asks for the password again.
- A test key sends nothing and costs nothing. Its code is always the first digits of `12345678`, and numbers ending in 0000 fail. It has 2,000 tries a day, and what it did is deleted after 30 days.
- One phone gets at most 5 codes in 10 minutes and 20 a day from one customer, and 50 SMS a day. A code allows five tries in five minutes.
- Test keys work from anywhere, so they have limits of their own and never see the real balance. A lost one cannot stop real SMS.
- An SMS that could not leave within 5 minutes is not sent any more, and its money goes back.
- The name in front of a code may hold no link and no phone number.
- Webhooks go only to public addresses. The address is checked again at the moment of connecting, and redirects are not followed.
- Webhook secrets are encrypted with AES-256-GCM.

## How identity papers are guarded

- NID numbers and files are encrypted with AES-256-GCM before they reach the database, with a key that is not in it.
- Nobody can download a file again through the website, not even its owner. A stolen login does not give away an NID.
- The API looks at the file itself. Only real JPG, PNG and PDF files are kept.
- A Super Admin sees the last four digits of an NID. Whoever opens a paper or the whole number is written down first, and can do so 200 times an hour.
- The admin sees which other customers gave the same NID.
- Papers nobody handed in are deleted after 90 days.
- Before the NID is approved there are no recharges, live keys or campaigns. Before the business papers are approved a day has 1,000 SMS.

## How money is guarded

- A balance changes in one place, `moveMoney()`, in one database statement, together with a line that says why.
- The database refuses a balance below zero, and refuses to change or delete such a line.
- Money is added only when the payment company itself says so, for the exact amount, and only once per payment.
- Payments nobody came back from are checked every five minutes, for a day.
- Someone may pay in one window and cancel in another. The payment company is asked before a recharge is cancelled and again for three days, once an hour and whenever someone opens it. They get an SMS when the money was there after all.
- Money that comes in after an account was closed shows up on the first page of the Super Admin, so it can go back.
- A bank transfer is added by a Super Admin with the bank's own number, which works once. One nobody paid is cancelled after two weeks, and the money can still be added when it comes later. A payment of another amount counts with the amount the payment company says.
- By hand a Super Admin can add or take at most 10,000 taka at a time, with a reason and the password.
- The database refuses to change or delete a line of the activity log.

## How spam is held back

- A campaign that mentions a prize, a PIN or password, or a website we have not seen from this customer waits until a Super Admin has read it. So does one to far more people than the customer usually writes to.
- SMS through the API are not read by anyone first, so texts that only a scam would have are refused: shortened links, or a prize together with a link or a PIN.
- Words are also seen when letters are swapped for ones that look alike, or pulled apart: "pr1ze", "P.I.N".
- On a site where anyone can make a page, such as facebook.com or forms.gle, only the page itself is remembered, never the site.
- One button stops the sending of every customer. Login codes of our own still go out.

## Licence

All rights reserved, see [LICENSE](./LICENSE).
