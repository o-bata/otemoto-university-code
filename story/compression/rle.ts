import { SIZE, pixelAt } from "./picture.ts";

// ラン: 同じ色が続いているところ。色と、続く個数で表す
export type Run = { color: number; count: number };

// y 行目を左から読み、同じ色が続く間を 1 つのランにまとめる。ランは行の終わりで区切る
export function findRuns(picture: Uint8Array, y: number) {
  const runs: Run[] = [];
  for (let x = 0; x < SIZE; x++) {
    const color = pixelAt(picture, x, y);
    const last = runs.at(-1);
    if (last && last.color === color) {
      last.count++;
    } else {
      runs.push({ color, count: 1 });
    }
  }
  return runs;
}

// 1 つのランを、色 1 バイトと個数 1 バイトの 1 組にして、上の行から順に並べる
export function compress(picture: Uint8Array) {
  const bytes: number[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (const run of findRuns(picture, y)) bytes.push(run.color, run.count);
  }
  return Uint8Array.from(bytes);
}

// 組を前から順に読み、色を個数の分だけ並べ直す
export function decompress(bytes: Uint8Array) {
  const pixels: number[] = [];
  for (let i = 0; i < bytes.length; i += 2) {
    const color = bytes[i];
    const count = bytes[i + 1];
    if (color === undefined || count === undefined) throw new Error("バイト列が組の途中で終わっている");
    for (let n = 0; n < count; n++) pixels.push(color);
  }
  return Uint8Array.from(pixels);
}
