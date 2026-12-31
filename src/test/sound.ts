/** A WAV file with a quiet hum in it */
export function wav(seconds = 5, { rate = 8000, channels = 1, bits = 16, extra = Buffer.alloc(0) } = {}) {
  const sound = Buffer.alloc((seconds * rate * channels * bits) / 8, 7);
  const format = Buffer.alloc(24);
  format.write("fmt ", 0, "latin1");
  format.writeUInt32LE(16, 4);
  format.writeUInt16LE(1, 8);
  format.writeUInt16LE(channels, 10);
  format.writeUInt32LE(rate, 12);
  format.writeUInt32LE((rate * channels * bits) / 8, 16);
  format.writeUInt16LE((channels * bits) / 8, 20);
  format.writeUInt16LE(bits, 22);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(sound.length);
  const blocks = Buffer.concat([Buffer.from("WAVE"), format, extra, Buffer.from("data"), length, sound]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(blocks.length);
  return Buffer.concat([Buffer.from("RIFF"), size, blocks]);
}
