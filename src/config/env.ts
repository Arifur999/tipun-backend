import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true });

const secret = (name: string) => z.string({ error: `${name} is required` }).min(32, `${name} must be at least 32 characters`);

const envSchema = z
  .object({
    // A server that forgets to say what it is gets the strict rules
    NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
    PORT: z.coerce.number().int().positive().default(5000),
    DATABASE_URL: z.string({ error: "DATABASE_URL is required" }).min(1, "DATABASE_URL is required"),
    WEB_URL: z.url().default("http://localhost:3000"),
    AUTH_SECRET: secret("AUTH_SECRET"),
    WEB_APP_KEY: secret("WEB_APP_KEY"),
    // Encrypts what we have to read again later. Losing it means losing that data.
    DATA_KEY: secret("DATA_KEY"),
    // How many proxies stand in front of this server. API keys are tied to an IP address, and this says whose word on it counts.
    PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    // A real supplier gets its own name here once one is chosen
    SMS_SUPPLIER: z.enum(["log"]).default("log"),
    // "none" switches calls off everywhere
    CALL_SUPPLIER: z.enum(["none", "log"]).default("none"),
    MAIL_SUPPLIER: z.enum(["log"]).default("log"),
    PAYMENT_SUPPLIER: z.enum(["test"]).default("test"),
    // Where bank transfers go, as the customer should read it. Without it the bank is not offered.
    BANK_ACCOUNT: z.string().trim().min(1).max(500).optional(),
  })
  .refine((e) => e.AUTH_SECRET !== e.WEB_APP_KEY, { path: ["WEB_APP_KEY"], message: "must not be the same as AUTH_SECRET" })
  .refine((e) => ![e.AUTH_SECRET, e.WEB_APP_KEY].includes(e.DATA_KEY), { path: ["DATA_KEY"], message: "must not be the same as another secret" })
  .refine((e) => e.NODE_ENV !== "production" || e.WEB_URL.startsWith("https://"), { path: ["WEB_URL"], message: "must be https in production" })
  .refine((e) => e.NODE_ENV !== "production" || (e.SMS_SUPPLIER !== "log" && e.MAIL_SUPPLIER !== "log"), {
    path: ["SMS_SUPPLIER"],
    message: "production needs a real SMS and mail supplier, or login codes would only end up in the log",
  })
  .refine((e) => e.NODE_ENV !== "production" || e.CALL_SUPPLIER !== "log", {
    path: ["CALL_SUPPLIER"],
    message: "production needs a real call supplier or none, or customers would pay for calls nobody gets",
  })
  .refine((e) => e.NODE_ENV !== "production" || e.PAYMENT_SUPPLIER !== "test", {
    path: ["PAYMENT_SUPPLIER"],
    message: "production needs a real payment company, or customers could give themselves money",
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(values: NodeJS.ProcessEnv): Env {
  const parsed = envSchema.safeParse(values);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid environment variables: ${problems}`);
  }
  return parsed.data;
}

export const env = parseEnv(process.env);
