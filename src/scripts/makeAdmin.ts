import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import AppError from "../app/errorHelpers/AppError.js";
import { prisma } from "../app/lib/prisma.js";
import { makeAdmin } from "../app/module/auth/auth.admin.js";
import { AuthValidation } from "../app/module/auth/auth.validation.js";
import { env } from "../config/env.js";

const say = (text: string) => void process.stdout.write(`${text}\n`);

/** Shows what we ask, but not what is typed while `hidden` is on. A password never belongs on the screen or in the command itself. */
let hidden = false;
const screen = new Writable({
  write(chunk: Buffer, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const terminal = createInterface({ input: process.stdin, output: screen, terminal: process.stdin.isTTY });

async function ask(question: string, { secret = false } = {}) {
  if (!secret) return terminal.question(`${question}: `);
  process.stdout.write(`${question}: `);
  hidden = true;
  const answer = await terminal.question("");
  hidden = false;
  say("");
  return answer;
}

async function askEverything() {
  const name = await ask("Name");
  const phone = await ask("Mobile number, like 01712345678");
  const email = await ask("Email");
  const password = await ask("New password, 12 characters or more (nothing shows while you type)", { secret: true });
  if ((await ask("The same password again", { secret: true })) !== password) throw new Error("The two passwords are not the same");
  return { name, phone, email, password };
}

try {
  const form = AuthValidation.admin.safeParse(await askEverything());
  if (!form.success) throw new Error(form.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`).join("\n"));
  await makeAdmin(form.data);
  say(`Done. Log in at ${env.WEB_URL}/login with the mobile number. The panel then asks you to set up an authenticator app.`);
} catch (error) {
  if (!(error instanceof Error)) throw error;
  say(error instanceof AppError || error.name === "Error" ? error.message : String(error));
  process.exitCode = 1;
} finally {
  terminal.close();
  await prisma.$disconnect();
}
