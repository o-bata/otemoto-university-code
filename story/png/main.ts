import { drawPicture, height, makePicture, width } from "./picture.ts";
import { compressRows } from "./pixels.ts";

const original = makePicture((x, y) => {
  const gray = (x + y) % 2 === 0 ? 0 : 255;
  return [gray, gray, gray];
});

drawPicture(original);
console.log(`${width * height} 画素、RGB ${original.length} バイト`);

const { rowLength, compressed } = compressRows(original, width, height);
console.log(`行頭を含む ${rowLength} バイト → 圧縮後 ${compressed.length} バイト`);
