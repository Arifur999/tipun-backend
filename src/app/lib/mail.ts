import { env } from "../../config/env.js";
import { logger } from "../shared/logger.js";

interface Mail {
  to: string;
  subject: string;
  text: string;
}

const suppliers: Record<typeof env.MAIL_SUPPLIER, (mail: Mail) => Promise<void>> = {
  log: async (mail) => logger.info(`Mail to ${mail.to}: ${mail.subject}\n${mail.text}`),
};

export const mail = { send: (message: Mail) => suppliers[env.MAIL_SUPPLIER](message) };
