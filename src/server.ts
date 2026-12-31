import app from "./app.js";
import { backgroundDone } from "./app/lib/background.js";
import { removeExpired } from "./app/lib/cleanup.js";
import { prisma } from "./app/lib/prisma.js";
import { callWaiting } from "./app/module/call/call.send.js";
import { callDue } from "./app/module/campaign/campaign.caller.js";
import { sendDue } from "./app/module/campaign/campaign.sender.js";
import { sendWaiting } from "./app/module/sms/sms.send.js";
import { RechargeService } from "./app/module/wallet/wallet.recharge.js";
import { deliverDue } from "./app/module/webhook/webhook.events.js";
import { logger } from "./app/shared/logger.js";
import { env } from "./config/env.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const server = app.listen(env.PORT, () => logger.info(`Tipun API is running on http://localhost:${env.PORT}`));

/** Runs a job again and again. One that fails is logged and simply tried again next time. */
const every = (minutes: number, name: string, job: () => Promise<unknown>) =>
  setInterval(() => void job().catch((error) => logger.error(`${name} failed`, error)), minutes * MINUTE);

const jobs = [every(60, "Cleanup", removeExpired), every(5, "Checking unfinished recharges", () => RechargeService.checkUnfinished())];

/** Runs a round of work again and again. The next one starts a second after the last one has ended, so rounds never pile up. */
let stopping = false;
async function keepDoing(name: string, round: () => Promise<unknown>) {
  while (!stopping) {
    await round().catch((error) => logger.error(`${name} failed`, error));
    await new Promise((done) => setTimeout(done, SECOND));
  }
}
const rounds = [
  keepDoing("Sending campaigns", () => sendDue()),
  keepDoing("Calling for campaigns", () => callDue()),
  keepDoing("Sending waiting SMS", sendWaiting),
  keepDoing("Making waiting calls", callWaiting),
  keepDoing("Telling webhooks", deliverDue),
];

/** Lets running requests, SMS, calls and webhooks finish before the process ends, for example during a deploy. */
async function finish() {
  await Promise.all(rounds);
  await backgroundDone();
  await prisma.$disconnect();
}
const stop = () => {
  stopping = true;
  jobs.forEach(clearInterval);
  server.close(() => void finish().finally(() => process.exit(0)));
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
