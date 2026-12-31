import { describe, expect, it } from "vitest";
import { wav } from "../../../test/sound.js";
import { newCustomer } from "../../../test/website.js";
import { prisma } from "../../lib/prisma.js";
import type { Voices, VoiceView } from "./voice.interface.js";

describe("recordings", () => {
  it("wait until we have listened, and the customer can play them", async () => {
    const { browser } = await newCustomer();
    const added = await browser.record("  অর্ডার   কনফার্ম ", wav(22));
    expect(added.status).toBe(201);
    expect(added.body.data).toMatchObject({ name: "অর্ডার কনফার্ম", status: "WAITING", refusedFor: null, seconds: 22 });
    const { voices: data } = (await browser.read("/voices")).body.data as Voices;
    expect(data).toHaveLength(1);
    expect(data[0]).not.toHaveProperty("audio");

    const played = await browser.read(`/voices/${data[0]?.id}/sound`);
    expect(played.headers["content-type"]).toBe("audio/wav");
    expect(played.headers["cache-control"]).toBe("no-store");
    expect(Buffer.compare(played.body as Buffer, wav(22))).toBe(0);
  });

  it("are refused when they are no phone-quality sound, too large or have an odd name", async () => {
    const { browser } = await newCustomer();
    expect((await browser.record("Order", Buffer.from("ID3 an MP3 file"))).body.code).toBe("VOICE_NOT_RIGHT");
    expect((await browser.record("Order", Buffer.alloc(900_000))).body.code).toBe("BAD_REQUEST");
    for (const name of ["", "a", "a".repeat(41), "<b>order</b>", "a\u0000b", "-order"])
      expect((await browser.record(name, wav())).body.code).toBe("VALIDATION_FAILED");
    expect((await browser.read("/voices")).body.data).toEqual({ callsAreOn: true, voices: [] });
  });

  it("have one of each name, and never more than twenty", async () => {
    const { browser, businessId } = await newCustomer();
    expect((await browser.record("Order", wav())).status).toBe(201);
    expect((await browser.record("Order", wav())).body.code).toBe("ALREADY_EXISTS");
    const others = Array.from({ length: 18 }, (_, index) => ({ businessId, name: `Offer ${index}`, seconds: 5, audio: new Uint8Array(wav()) }));
    await prisma.voice.createMany({ data: others });
    const answers = await Promise.all(["One", "Two", "Three"].map((name) => browser.record(name, wav())));
    expect(answers.map(({ body }) => body.code).sort()).toEqual(["VOICES_FULL", "VOICES_FULL", undefined]);
  });

  it("belong to one customer", async () => {
    const [{ browser }, { browser: other }] = [await newCustomer(), await newCustomer()];
    const { id } = (await browser.record("Order", wav())).body.data as VoiceView;
    expect((await other.read(`/voices/${id}/sound`)).body.code).toBe("NOT_FOUND");
    expect((await other.remove(`/voices/${id}`)).body.code).toBe("NOT_FOUND");
    expect((await browser.remove(`/voices/${id}`)).status).toBe(200);
    expect((await browser.remove(`/voices/${id}`)).body.code).toBe("NOT_FOUND");
  });

  it("need a checked identity", async () => {
    const { browser } = await newCustomer("OWN_BUSINESS", "STARTER");
    expect((await browser.record("Order", wav())).body.code).toBe("KYC_NEEDED");
  });
});
