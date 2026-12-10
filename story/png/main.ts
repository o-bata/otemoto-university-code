import { readFileSync, writeFileSync } from "node:fs";
import { drawPicture, height, makePicture, width } from "./picture.ts";
import { compressRows, readPixels } from "./pixels.ts";
import { makePng } from "./png.ts";
import { readChunks } from "./read-png.ts";

const original = makePicture((x, y) => {
  const gray = (x + y) % 2 === 0 ? 0 : 255;
  return [gray, gray, gray];
});

drawPicture(original);
console.log(`${width * height} 画素、RGB ${original.length} バイト`);

const changed = Buffer.from(original);
const redPixel = { x: 0, y: 0 };
changed.set([255, 0, 0], (redPixel.y * width + redPixel.x) * 3);

writePicture("original.png", original);
writePicture("changed.png", changed);

function writePicture(name: string, rgb: Buffer): void {
  const { rowLength, compressed } = compressRows(rgb, width, height);
  console.log(`行頭を含む ${rowLength} バイト → 圧縮後 ${compressed.length} バイト`);
  const file = new URL(name, import.meta.url);
  const png = makePng(width, height, compressed);
  writeFileSync(file, png);
  console.log(`story/png/${name}　${png.length} バイト`);
  const saved = readFileSync(file);
  const chunks = readChunks(saved);
  console.log("シグネチャ 8 バイト");
  let total = 8;
  for (const { type, data } of chunks) {
    const size = data.length + 12;
    total += size;
    console.log(`${type} ${size} バイト（中身 ${data.length}）`);
  }
  console.log(`内訳の合計 ${total} / ファイル ${saved.length} バイト`);
  const idat = chunks.find(chunk => chunk.type === "IDAT")!;
  console.log(`IDAT の中身以外 ${total - idat.data.length} バイト（シグネチャ + IHDR + IDAT の枠 12 + IEND）`);

  const header = chunks.find(chunk => chunk.type === "IHDR")!.data;
  if (header.length !== 13 || header.readUInt32BE(0) !== width || header.readUInt32BE(4) !== height) {
    throw new Error("IHDR の寸法が元の絵と違います");
  }
  const restored = readPixels(idat.data, width, height);
  let matches = 0;
  for (let offset = 0; offset < rgb.length; offset += 3) {
    if (restored.readUIntBE(offset, 3) === rgb.readUIntBE(offset, 3)) matches++;
  }
  console.log(`${matches}/${width * height} 画素一致`);
  if (matches !== width * height) process.exitCode = 1;
  for (const { type, recorded, calculated } of chunks) {
    const same = recorded === calculated;
    console.log(`${type}　記録 ${hex(recorded)}　再計算 ${hex(calculated)}　${same ? "一致" : "不一致"}`);
    if (!same) process.exitCode = 1;
  }
}

function hex(crc: number): string {
  return crc.toString(16).padStart(8, "0");
}
