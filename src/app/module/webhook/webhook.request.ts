import { createHmac } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { guardedLookup, mayOpen } from "./webhook.address.js";

const PATIENCE_MS = 10_000;

/** "t=1767000000,v1=..." with one v1 for each secret. The time is signed too, so an old message cannot be sent again as a new one. */
export function sign(body: string, secrets: string[], seconds = Math.floor(Date.now() / 1000)) {
  const marks = secrets.map((secret) => `v1=${createHmac("sha256", secret).update(`${seconds}.${body}`).digest("hex")}`);
  return [`t=${seconds}`, ...marks].join(",");
}

interface Message {
  url: string;
  body: string;
  secrets: string[];
  /** Stays the same when we try again, so the customer can tell a repeat from a new one */
  id: string;
}

/** Brings one message to a customer's server and says with which status it answered. Null means no answer. Redirects are not followed. */
export function bring({ url, body, secrets, id }: Message): Promise<number | null> {
  // Checked again here: the address may be older than our rules
  if (!mayOpen(url)) return Promise.resolve(null);
  const { request } = url.startsWith("https:") ? https : http;
  return new Promise((resolve) => {
    const call = request(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "User-Agent": "Tipun-Webhook/1",
          "X-Event-Id": id,
          "X-Signature": sign(body, secrets),
        },
        agent: false,
        lookup: guardedLookup,
        signal: AbortSignal.timeout(PATIENCE_MS),
      },
      (answer) => {
        resolve(answer.statusCode ?? null);
        // What else it says does not matter to us, and it could be endless
        answer.destroy();
      },
    );
    call.on("error", () => resolve(null));
    // An answer like "101 Switching Protocols" closes the line without an answer or an error
    call.on("close", () => resolve(null));
    call.end(body);
  });
}

export const isFine = (status: number | null) => status !== null && status >= 200 && status < 300;
