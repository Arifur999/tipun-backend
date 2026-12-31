import AppError from "../../errorHelpers/AppError.js";

/** What a phone line carries: one channel, 8,000 samples a second, two bytes each. The website turns every recording into this. */
const RATE = 8000;
const BYTES_PER_SECOND = RATE * 2;
const HEADER = 44;

/** A call costs one minute at most, so there has to be time left to press a key. */
export const MAX_SECONDS = 45;
const MIN_SECONDS = 2;

/** Every block of a WAV file has a name of four letters and its length in front */
function findBlock(file: Buffer, name: string) {
  let at = 12;
  while (at + 8 <= file.length) {
    const length = file.readUInt32LE(at + 4);
    if (file.toString("latin1", at, at + 4) === name) return file.subarray(at + 8, at + 8 + length);
    // Blocks start at even places
    at += 8 + length + (length % 2);
  }
  return null;
}

const isPhoneSound = (format: Buffer) =>
  format.length >= 16 && format.readUInt16LE(0) === 1 && format.readUInt16LE(2) === 1 && format.readUInt32LE(4) === RATE && format.readUInt16LE(14) === 16;

function writeHeader(length: number) {
  const header = Buffer.alloc(HEADER);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(HEADER - 8 + length, 4);
  header.write("WAVEfmt ", 8, "latin1");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(BYTES_PER_SECOND, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "latin1");
  header.writeUInt32LE(length, 40);
  return header;
}

/** Takes only the sound out of an uploaded file and writes a new file around it, so nothing else that was in there is kept. */
export function readSound(file: Buffer) {
  const isWav = file.length > HEADER && file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WAVE";
  const format = isWav ? findBlock(file, "fmt ") : null;
  const sound = format && isPhoneSound(format) ? findBlock(file, "data") : null;
  if (!sound) throw new AppError("VOICE_NOT_RIGHT");
  const whole = sound.subarray(0, sound.length - (sound.length % 2));
  const seconds = Math.round(whole.length / BYTES_PER_SECOND);
  if (seconds < MIN_SECONDS || whole.length > MAX_SECONDS * BYTES_PER_SECOND) throw new AppError("VOICE_NOT_RIGHT");
  return { seconds, audio: Buffer.concat([writeHeader(whole.length), whole]) };
}
