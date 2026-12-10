import { writeFileSync } from "node:fs";
import { drawPicture, height, makePicture, width } from "./picture.ts";
import { compressRows } from "./pixels.ts";
import { makePng } from "./png.ts";

const original = makePicture((x, y) => {
  const gray = (x + y) % 2 === 0 ? 0 : 255;
  return [gray, gray, gray];
});

drawPicture(original);
console.log(`${width * height} 画素、RGB ${original.length} バイト`);

writePicture("original.png", original);

function writePicture(name: string, rgb: Buffer): void {
  const { rowLength, compressed } = compressRows(rgb, width, height);
  console.log(`行頭を含む ${rowLength} バイト → 圧縮後 ${compressed.length} バイト`);
  const file = new URL(name, import.meta.url);
  const png = makePng(width, height, compressed);
  writeFileSync(file, png);
  console.log(`story/png/${name}　${png.length} バイト`);
}
