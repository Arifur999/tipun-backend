import app from "./app.js";
import { removeExpired } from "./app/lib/cleanup.js";
import { prisma } from "./app/lib/prisma.js";
import { logger } from "./app/shared/logger.js";
import { env } from "./config/env.js";

const HOUR = 60 * 60 * 1000;

const server = app.listen(env.PORT, () => logger.info(`Tipun API is running on http://localhost:${env.PORT}`));

const cleanup = setInterval(() => void removeExpired().catch((error) => logger.error("Cleanup failed", error)), HOUR);

/** Lets running requests finish before the process ends, for example during a deploy. */
const stop = () => {
  clearInterval(cleanup);
  server.close(() => void prisma.$disconnect().finally(() => process.exit(0)));
};
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
