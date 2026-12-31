import { logger } from "../shared/logger.js";

const running = new Set<Promise<unknown>>();

/** Starts something that may go on after the answer is out. It never throws: what goes wrong is logged. */
export function inBackground(name: string, job: () => Promise<unknown>) {
  const work = job()
    .catch((error) => logger.error(`${name} failed`, error))
    .finally(() => running.delete(work));
  running.add(work);
}

/** Waits until everything that was started is done, for example before the process ends. */
export async function backgroundDone() {
  while (running.size > 0) await Promise.all(running);
}
