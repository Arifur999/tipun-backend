# Tipun API

## Commands

```bash
pnpm db:up        # starts this project's own Postgres on port 5434
pnpm migrate      # applies migrations and makes a new one when the schema changed
pnpm dev          # http://localhost:5000
pnpm lint
pnpm typecheck
pnpm test         # uses the database tipun_test, which it makes itself and empties every time
```

## Rules

- **Layering is `route -> controller -> service`.** Only services touch the database. One folder per feature in `src/app/module`.
- **Errors are codes.** Throw `new AppError("WRONG_CODE")`. The website turns the code into Bangla or English. A new reason goes in `AppError.ts` and in the website's copy.
- **Better Auth's own addresses are never mounted.** Everything goes through `module/auth`, which adds the limits. Fields on `User` stay `input: false`, and no form ever picks a role.
- `/auth` answers only the website (`webOnly`). Read the visitor from `res.locals.visitor`, never from a header.
- **Every address of the panel says who of a team it is for**: `checkOwner` (keys, papers, money that leaves, limits, the team), `checkTeam` (everyone), and `checkSend` on top for what costs money, goes out or cannot be brought back, such as deleting a list. `team.access.test.ts` lists them all and fails for a new one without a place. Pausing and stopping is for everyone.
- Someone joins a team only through the link in an SMS, which also proves their number. That SMS holds nothing the owner typed. A number that has an account gets no link, and the owner must not see that. Whoever is removed loses the login with `eraseLogin`, as they do when an account is erased.
- **Answer the same whether a number or email is known or not**, until the person has proven who they are.
- One exception, on purpose: login tries are counted per person, so someone who fills up a number can see that an email belongs to it. Counting them apart would give a stranger twice the tries.
- `User.email` holds only a confirmed address. A typed one waits in `pendingEmail`, and nothing may be sent to it except the confirm link. Super Admin included, every user needs a `TwoFactor` row, or the lock after five wrong codes does not work for them.
- `/admin` is closed without the role and an authenticator app (`checkAdmin`). Nothing on the web can make a Super Admin, only `scripts/makeAdmin.ts`, and only `scripts/turnOffApp.ts` helps one who lost the app. A new admin address that moves money, approves identity papers, opens something again or decides about a customer who was flagged asks `requirePassword`. Stopping something never does.
- Everything a Super Admin changes is written down with `logActivity` in the same transaction, with a `note` that says what exactly. The log cannot be changed, so nothing secret may go into a note. Hide actions a customer should not see in `safety.service.ts`.
- Suspending someone and letting them in again both go through `setStatus`, which calls `shutOut`: no session, remembered device, half-finished login or waiting email from before may work afterwards.
- Anything a stranger can repeat needs `countTry` with a limit in the module's `*.limits.ts`. Count `visitor.network`, not `visitor.ip`: one IPv6 visitor has billions of addresses.
- Tests that change something for every customer go in a file `*.alone.test.ts`, which runs after all others.
- Codes and tokens are stored as a keyed hash (`keyedHash`) and compared with `sameText`. API keys are long enough for `plainHash`. What we must read again later is encrypted with `seal`. No code, key or secret in a log, an SMS row or an error.
- **`/v1` is a promise to customers.** Never rename or remove a field, an error word or an event there, only add. Their software reads it.
- `req.ip` decides where an API key works, so `PROXY_HOPS` must be right on every server. Never read `X-Forwarded-For` yourself.
- The price of an SMS is taken with `payFor()`. It also refuses SMS while the customer has stopped all sending, over the daily limit they set, before their NID is checked, and over 1,000 a day before their business papers are. Orders by area have the same limit, counted when the customer says yes (`checkDailyArea`).
- What an SMS costs comes from `smsRate(businessId, sender)`: the price we agreed on with this customer, or the usual one. An SMS under their own name (`BRAND_SMS`) has a price of its own. New prices start at midnight and never change SMS that are written down already. `lib/prices.ts` holds the first ones, for an empty table.
- A sender name goes on an SMS only when it is exactly `business.senderName`. A Super Admin turns it on after the supplier has registered it. A name on the papers is only a wish.
- A monthly fee exists only for a customer we agreed on one with (`Business.monthFee`). `takeFee` takes it with the first SMS or call of a month, so a month with nothing sent costs nothing, and it never comes back. `payFor` and `payForCalls` call it. What shows a cost before something starts adds `feeOf().due`. An order by area never takes it, because its price is a promise.
- A call costs one minute at most (`MAX_CALL_SECONDS`), and only when somebody picked up. The price is taken when it is planned, and `finish` in `call.send.ts` is the only place where a call ends. It writes the end down once, whoever tells it.
- Nobody hears a recording before a Super Admin has listened to it. `soundOf` gives only approved ones, and `requireVoice` asks again when a campaign starts. An admin can take an approved one back at any time.
- Whatever a customer writes is checked the way people see it: `smsText` takes hidden signs out with `visible`, and the word lists read every way in `readings` (swapped and spread letters, `utils/readings.ts`). A new place where a customer writes something that is sent has to use `smsText` too.
- Check long lists with `inPieces`. A list of 50,000 names checked in one go would leave everyone else without an answer.
- What the keys mean in a campaign (`CAMPAIGN_KEYS`) is said in the recordings of customers, so it can never change.
- A phone that rings wakes people up: calls go out only while `isDaytime`, also through `/v1`, and never to someone who asked to stop. A call can wait in line, so ask again right before the phone rings. In a campaign it never comes before its SMS, but it does come when that SMS could not be sent.
- A call supplier goes in `lib/call.ts`: hang up after `maxSeconds`, and tell the result once through `endCall`. A request to a supplier needs a time limit well below ten minutes. We wait ten minutes for a result. One that comes later changes no money, but somebody who pressed 9 still has to be stopped.
- "Stop all sending" for everyone (`lib/platform.ts`) and a suspension hold in the same places as `Business.stoppedAt`.
- Every campaign goes through `doubtsAbout` when it starts. New spam rules belong in `sms.rules.ts`, with examples in its test of what must and must not be held. A site where anyone can make a page goes in `SHARED`, or one look at a page there would let every other page through. An ending of a website that is also a word or a part of a name ("Md.Al Amin"), in English or in Banglish, goes in `WORDS` and not in `SURE`, or every missing space holds a campaign. The SMS API refuses every prize next to a PIN, a code or a password that is not handed out, also in a warning, because nobody reads those texts first. A campaign with a warning waits for a Super Admin. Whether it goes to far more people than usual (`isFarMore`) is asked after `payFor`, inside the same transaction, or two campaigns started at the same moment would not see each other.
- Threats, abuse and clear scams are refused at once with `forbidHarm` and `forbidScam`, wherever a customer writes something people will read. Each try is kept as a `Flag`. New words go in `watch.words.ts`, with examples of what must and must not be stopped. A violent word alone is never enough: pest control, butchers and photographers use them too, and three wrong hits stop an honest shop. The customer is warned, but no answer, SMS or error may say that somebody looks at it.
- After three harmful texts or ten tries, `Business.heldAt` stops the customer's sending in the same places as `stoppedAt`. Only an admin turns it on again. Scams alone never do this.
- The same SMS to very many people through `/v1` puts the customer in the list of accounts to watch (`watch.bulk.ts`, rule `BULK`): at 100 a day when a campaign with it would be held, at 1,000 in any case. It refuses and holds nothing, and the customer hears nothing about it, because most of them are a shop with many orders.
- A supplier who reaches an area has no API, so orders by area (`module/area`) are done by hand. The customer pays only after a yes to exactly the price on the screen, and `AreaReview` gives back what was not used, once. Never show a customer `cost`, and never a number of someone in the area.
- An SMS counts for the day it went out, and while it waits for the day it is planned for. Campaigns ask `roomToday` in every round, because one that was paused may meet a full day.
- "Stop all sending" (`Business.stoppedAt`) has to hold everywhere at once: live keys, new SMS, SMS in line and running campaigns. Stopping needs no password and has no limit, going on needs the password.
- What was sold in a day or a month is counted in one place, `lib/sales.ts`, for the admin, the customer and one key, orders by area included. SMS are counted in parts, the way they are charged.
- What a customer or a key spent today is changed only by `lib/dailySpend.ts`. What comes back goes through `unspendToday` and `giveBack` with the day it was spent.
- What a customer may do depends on `Business.level`. Only `KycReview.decide` changes it. New things that cost money or reach strangers start with `requireVerified`.
- NID numbers and papers never go into a log, an error, a mail or an answer to the website, except the whole number for a Super Admin who asks for it (`showNid`), which is written down too. `KycReview.open` is the only way to a file, and it writes down who looked.
- Something important in an account changes only after `requirePassword`. That includes a live key (making it, changing it, turning it on) and the webhook with its secret: whoever has them can spend the money or read the answers. Turning the authenticator app off, or making new backup codes, needs a code as well.
- Someone with an authenticator app never gets a login code by SMS, or a stolen SIM card would be enough to get in.
- A confirmed email stays in use until the new one is confirmed. `Me.email` is the one that works, `Me.newEmail` the one that waits.
- Logging a device out also forgets the remembered devices (`trust-device-` rows), except the one that asks.
- A key that was removed keeps its row (`removedAt`), because SMS point at it. Every query for a customer's keys leaves those out.
- A test key costs nothing, so it needs an end: `API_LIMITS.testsPerDay`, and `removeExpired` deletes what it did after 30 days.
- Every price a key pays goes through `spend` and `giveBack`, together with `moveMoney`.
- Tell a customer's server something with `tell(tx, ...)`, in the transaction of the change itself. Requests to an address a customer typed go only through `bring`, which keeps us out of private networks.
- Work that goes on after the answer runs in `inBackground`, so the server can finish it before it stops. It must also survive being cut off: leave a row that a round in `server.ts` picks up. What has already happened outside is written down through `surely`, or a short break of the database would give back money for an SMS that went out.
- Everything a customer owns has a `businessId`, and every query filters on it. Another customer's record is `NOT_FOUND`, never `NOT_ALLOWED`.
- **Money moves only through `moveMoney()`**, inside the transaction it belongs to and with a `reference` that can exist once. Never write `Business.balance` yourself. Amounts travel as text (`toFixed(2)`).
- Only money that was paid in and not spent can go back (`refundable`), never a present. It leaves the balance when it is asked for (`takeOut`), one payout at a time, and `PayoutReview.refuse` puts it back. A customer never types where it should go: it goes back the way it came, so a stolen login cannot send it elsewhere.
- Closing an account is a suspension with `closedAt`, so it holds wherever `suspendedAt` does. `closeAccount` refuses while anything is under way or money is left. `eraseClosed` deletes what it held after `REOPEN_DAYS`. A new table with something a customer wrote or uploaded has to be deleted there too, and the website's privacy page says so.
- A `StoppedNumber` gets nothing from that customer's campaigns, whatever list it is in. Check it when sending, not when saving a list.
- **An SMS goes out at most once.** It is claimed (`SENDING`) before the supplier gets it, and one without an answer is never sent again and never charged. Campaigns send only through `sendDue`, from 9 AM to 9 PM and one campaign per customer in a round. SMS and codes through `/v1` may go out at any hour and also to stopped numbers, because someone is waiting for them.
- Whether a campaign may send is written in one place, `campaign.mayRun.ts`. It is asked when a round picks a campaign and once more when it takes the messages.
- A campaign takes the most it can cost when it starts and gives back the rest in `settle`, once.
- Bodies are at most 20 kB. A module that needs more reads its own body after the login check, like `module/contacts` and `module/kyc`.
- Only `payment.check` decides whether something was paid, never what comes back through a browser. A payment that was counted for another recharge makes this one `FAILED`, without an amount.
- The owner hears about a low balance once (`wallet.low.ts`, and `nowEnough` in `moveMoney` starts it again), and Super Admins about waiting work at most once an hour (`admin.notice.ts`). Something new that waits for them belongs in `whatWaits`.
- A notice to every customer (`module/news`) goes out by mail in rounds. `mailNews` takes the next few owners on before it sends anything, so nobody gets two mails.
- Ids are `uuid(7)`, times are `Timestamptz(3)`, money is `Decimal`, tables are snake_case and plural.
- Migrations only add. Never edit one that is on `main`, never `db push` or reset a shared database. Once customers use it, an index on a big table (`sms`, `calls`, `activity_logs`, `wallet_entries`) is made with `CREATE INDEX CONCURRENTLY` in a migration of its own, or nothing can be sent while it is built.
- This repo is public. No password, API key, `.env` file or customer data in a commit.
