import { createInterface } from "node:readline/promises";
import AppError from "../app/errorHelpers/AppError.js";
import { prisma } from "../app/lib/prisma.js";
import { turnOffAdminApp } from "../app/module/auth/auth.admin.js";
import { normalizePhone } from "../app/utils/phone.js";

const say = (text: string) => void process.stdout.write(`${text}\n`);
const terminal = createInterface({ input: process.stdin, output: process.stdout });

try {
  const phone = normalizePhone(await terminal.question("Mobile number of the Super Admin: "));
  if (!phone) throw new Error("This is not a mobile number");
  await turnOffAdminApp(phone);
  say("Done. They are logged out everywhere. The next login sends a code by SMS, and then the panel asks them to set up the app again.");
} catch (error) {
  if (!(error instanceof Error)) throw error;
  say(error instanceof AppError || error.name === "Error" ? error.message : String(error));
  process.exitCode = 1;
} finally {
  terminal.close();
  await prisma.$disconnect();
}
