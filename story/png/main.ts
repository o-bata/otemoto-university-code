import { drawPicture, height, makePicture, width } from "./picture.ts";

const original = makePicture((x, y) => {
  const gray = (x + y) % 2 === 0 ? 0 : 255;
  return [gray, gray, gray];
});

drawPicture(original);
console.log(`${width * height} 画素、RGB ${original.length} バイト`);
