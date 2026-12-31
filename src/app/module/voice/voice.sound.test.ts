import { describe, expect, it } from "vitest";
import { wav } from "../../../test/sound.js";
import { readSound } from "./voice.sound.js";

describe("reading a recording", () => {
  it("counts the seconds and keeps the sound as it is", () => {
    const file = wav(22);
    expect(readSound(file)).toEqual({ seconds: 22, audio: file });
  });

  it("throws away everything that is not sound", () => {
    const secret = Buffer.concat([Buffer.from("LIST"), Buffer.from([11, 0, 0, 0]), Buffer.from("my location"), Buffer.alloc(1)]);
    const { audio } = readSound(wav(5, { extra: secret }));
    expect(audio.includes("my location")).toBe(false);
    expect(audio).toEqual(wav(5));
  });

  it("takes only the sound of a phone line, not too short and not too long", () => {
    const wrong = [
      Buffer.alloc(0),
      Buffer.from("ID3 this is an MP3"),
      Buffer.from("RIFF1234WAVEfmt and then nothing that makes sense at all"),
      wav(5, { rate: 44_100 }),
      wav(5, { channels: 2 }),
      wav(5, { bits: 8 }),
      wav(1),
      wav(46),
    ];
    for (const file of wrong) expect(() => readSound(file)).toThrow("The recording");
    expect(readSound(wav(45)).seconds).toBe(45);
  });

  it("does not trust the length a file says it has", () => {
    const file = wav(5);
    file.writeUInt32LE(0xffffffff, 40);
    expect(readSound(file)).toEqual({ seconds: 5, audio: wav(5) });
    file.writeUInt32LE(0xffffffff, 16);
    expect(() => readSound(file)).toThrow("The recording");
  });
});
