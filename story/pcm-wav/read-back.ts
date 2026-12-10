import { readFileSync } from "node:fs";

export function verifyWav(bytes: Buffer, samples: number[], playbackRate: number): void {
  function match(field: string, actual: number | string, expected: number | string): void {
    if (actual !== expected) throw new Error(`${field} が不一致: ${actual} (期待値 ${expected})`);
  }

  if (bytes.length < 44) throw new Error("ヘッダーが 44 バイトに満たないため読み戻せません。");
  match("RIFF", bytes.toString("latin1", 0, 4), "RIFF");
  match("RIFF の長さ", bytes.readUInt32LE(4), bytes.length - 8);
  match("WAVE", bytes.toString("latin1", 8, 12), "WAVE");
  match("fmt", bytes.toString("latin1", 12, 16), "fmt ");
  match("fmt の長さ", bytes.readUInt32LE(16), 16);
  match("形式", bytes.readUInt16LE(20), 1);
  match("チャンネル数", bytes.readUInt16LE(22), 1);
  const rate = bytes.readUInt32LE(24);
  match("サンプルレート", rate, playbackRate);
  match("バイト数/秒", bytes.readUInt32LE(28), rate * 2);
  match("1 標本のバイト数", bytes.readUInt16LE(32), 2);
  match("ビット数", bytes.readUInt16LE(34), 16);
  match("data", bytes.toString("latin1", 36, 40), "data");
  const dataBytes = bytes.readUInt32LE(40);
  match("data の長さ", dataBytes, bytes.length - 44);
  const count = dataBytes / 2;
  match("標本数", count, samples.length);
  for (const [i, expected] of samples.entries()) {
    match(`標本 ${i}`, bytes.readInt16LE(44 + i * 2), expected);
  }
  console.log(`標本部分: ${dataBytes} バイト / ファイル全体: ${bytes.length} バイト`);
  console.log(`読み戻し: ヘッダーと全 ${count} 標本が一致 (${rate} 標本/秒、${count / rate} 秒)`);
}

export function readBack(file: URL, samples: number[], playbackRate: number): void {
  verifyWav(readFileSync(file), samples, playbackRate);
}
