import { expect } from "vitest";
import type { KycFileKind, KycStep } from "../generated/prisma/client.js";
import { newCustomer, type Browser } from "./website.js";

export const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("a photo of an NID".repeat(100))]);
export const PDF = Buffer.from("%PDF-1.7 a trade license");
export const person = { ownerName: "Nusrat Jahan", nid: "১৯৯০ 1234 567890123" };
export const shop = { businessName: "Nusrat Fashion", senderName: "NUSRAT" };

export const newStarter = () => newCustomer("OWN_BUSINESS", "STARTER");
export const upload = (browser: Browser, step: KycStep, kind: KycFileKind, data = JPG) => browser.upload(`/kyc/${step}/files/${kind}`, data);

/** Uploads everything a step needs and hands it in. */
export async function handIn(browser: Browser, step: KycStep = "IDENTITY", nid = person.nid) {
  const kinds: KycFileKind[] = step === "IDENTITY" ? ["NID_FRONT", "NID_BACK", "SELFIE"] : ["TRADE_LICENSE", "TIN", "LETTER"];
  const saved = await Promise.all(kinds.map((kind) => upload(browser, step, kind)));
  expect(saved.map(({ status }) => status)).toEqual([200, 200, 200]);
  expect((await browser.write(`/kyc/${step}`, step === "IDENTITY" ? { ...person, nid } : shop)).status).toBe(200);
}
