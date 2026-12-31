# Tipun API

## Commands

```bash
pnpm db:up        # starts this project's own Postgres on port 5434
pnpm migrate      # applies migrations and makes a new one when the schema changed
pnpm dev          # http://localhost:5000
pnpm lint
pnpm typecheck
pnpm test         # uses the database tipun_test, which it makes itself
```

## Rules

- **Layering is `route -> controller -> service`.** Only services touch the database. One folder per feature in `src/app/module`.
- **Errors are codes.** Throw `new AppError("WRONG_CODE")`. The website turns the code into Bangla or English. A new reason goes in `AppError.ts` and in the website's copy.
- **Better Auth's own addresses are never mounted.** Everything goes through `module/auth`, which adds the limits. Fields on `User` stay `input: false`, and no form ever picks a role.
- `/auth` answers only the website (`webOnly`). Read the visitor from `res.locals.visitor`, never from a header.
- **Answer the same whether a number or email is known or not**, until the person has proven who they are.
- One exception, on purpose: login tries are counted per person, so someone who fills up a number can see that an email belongs to it. Counting them apart would give a stranger twice the tries.
- `User.email` holds only a confirmed address. A typed one waits in `pendingEmail`, and nothing may be sent to it except the confirm link. Super Admin included, every user needs a `TwoFactor` row, or the lock after five wrong codes does not work for them.
- Suspending someone also deletes their sessions and `trust-device-` rows, or the old ones work again after the suspension.
- Anything a stranger can repeat needs `countTry` with a limit in the module's `*.limits.ts`. Count `visitor.network`, not `visitor.ip`: one IPv6 visitor has billions of addresses.
- Codes, tokens and keys are stored as a keyed hash (`keyedHash`) and compared with `sameText`.
- Everything a customer owns has a `businessId`, and every query filters on it. Another customer's record is `NOT_FOUND`, never `NOT_ALLOWED`.
- **Money moves only through `moveMoney()`**, inside the transaction it belongs to and with a `reference` that can exist once. Never write `Business.balance` yourself. Amounts travel as text (`toFixed(2)`).
- A `StoppedNumber` gets nothing from that customer's campaigns, whatever list it is in. Check it when sending, not when saving a list.
- **An SMS goes out at most once.** It is claimed (`SENDING`) before the supplier gets it, and one without an answer is never sent again and never charged. Campaigns send only through `sendDue`, from 9 AM to 9 PM.
- A campaign takes the most it can cost when it starts and gives back the rest in `settle`, once.
- Bodies are at most 20 kB. A module that needs more reads its own body after the login check, like `module/contacts`.
- Only `payment.check` decides whether something was paid, never what comes back through a browser.
- Ids are `uuid(7)`, times are `Timestamptz(3)`, money is `Decimal`, tables are snake_case and plural.
- Migrations only add. Never edit one that is on `main`, never `db push` or reset a shared database.
- This repo is public. No password, API key, `.env` file or customer data in a commit.
