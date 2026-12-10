import { checkPlayback } from "./checks.ts";

export function encodeWav(samples: number[], playbackRate: number): Buffer {
  checkPlayback(samples.length, playbackRate);
  const dataBytes = samples.length * 2;
  const bytes = Buffer.alloc(44 + dataBytes);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVE", 8);
  bytes.write("fmt ", 12);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); // 整数 PCM
  bytes.writeUInt16LE(1, 22); // モノラル
  bytes.writeUInt32LE(playbackRate, 24);
  bytes.writeUInt32LE(playbackRate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(dataBytes, 40);
  for (const [i, value] of samples.entries()) {
    bytes.writeInt16LE(value, 44 + i * 2);
  }
  return bytes;
}
