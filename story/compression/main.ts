import { draw, fromRows } from "./picture.ts";

const original = fromRows([
  "........",
  "########",
  "........",
  "########",
  "........",
  "########",
  "........",
  "########",
]);

function report(title: string, picture: Uint8Array) {
  console.log(title);
  console.log(draw(picture));
  console.log(`そのままの大きさ: ${picture.length} バイト`);
}

report("元の絵", original);
