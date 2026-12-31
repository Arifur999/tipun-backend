import app from "./app.js";
import { removeExpired } from "./app/lib/cleanup.js";
import { prisma } from "./app/lib/prisma.js";
import { RechargeService } from "./app/module/wallet/wallet.recharge.js";
import { logger } from "./app/shared/logger.js";
import { env } from "./config/env.js";

const MINUTE = 60 * 1000;

const server = app.listen(env.PORT, () => logger.info(`Tipun API is running on http://localhost:${env.PORT}`));

/** Runs a job again and again. One that fails is logged and simply tried again next time. */
const every = (minutes: number, name: string, job: () => Promise<unknown>) =>
  setInterval(() => void job().catch((error) => logger.error(`${name} failed`, error)), minutes * MINUTE);

const jobs = [every(60, "Cleanup", removeExpired), every(5, "Checking unfinished recharges", () => RechargeService.checkUnfinished())];

/** Lets running requests finish before the process ends, for example during a deploy. */
const stop = () => {
  jobs.forEach(clearInterval);
  server.close(() => void prisma.$disconnect().finally(() => process.exit(0)));
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
