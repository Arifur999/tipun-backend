import app from "./app.js";
import { removeExpired } from "./app/lib/cleanup.js";
import { prisma } from "./app/lib/prisma.js";
import { sendDue } from "./app/module/campaign/campaign.sender.js";
import { RechargeService } from "./app/module/wallet/wallet.recharge.js";
import { logger } from "./app/shared/logger.js";
import { env } from "./config/env.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const server = app.listen(env.PORT, () => logger.info(`Tipun API is running on http://localhost:${env.PORT}`));

/** Runs a job again and again. One that fails is logged and simply tried again next time. */
const every = (minutes: number, name: string, job: () => Promise<unknown>) =>
  setInterval(() => void job().catch((error) => logger.error(`${name} failed`, error)), minutes * MINUTE);

const jobs = [every(60, "Cleanup", removeExpired), every(5, "Checking unfinished recharges", () => RechargeService.checkUnfinished())];

/** Sends campaigns in rounds. The next round starts a second after the last one has ended, so rounds never pile up. */
let stopping = false;
async function keepSending() {
  while (!stopping) {
    await sendDue().catch((error) => logger.error("Sending campaigns failed", error));
    await new Promise((done) => setTimeout(done, SECOND));
  }
}
const sending = keepSending();

/** Lets running requests and SMS finish before the process ends, for example during a deploy. */
const stop = () => {
  stopping = true;
  jobs.forEach(clearInterval);
  server.close(() => void sending.then(() => prisma.$disconnect()).finally(() => process.exit(0)));
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
