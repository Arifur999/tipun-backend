import { logger } from "../shared/logger.js";

const WAITS = [200, 1000, 5000];

/**
 * For writing down what has already happened outside, such as an SMS that went out. When the database is away for a moment we try again:
 * without that line we would take the SMS for a failed one and give its money back. `write` has to do nothing when it worked before.
 */
export async function surely<T>(name: string, write: () => Promise<T>): Promise<T> {
  for (const wait of WAITS) {
    try {
      return await write();
    } catch (error) {
      logger.error(`${name} could not be written down, trying again`, error);
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  return write();
}
