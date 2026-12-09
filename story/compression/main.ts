import { BLACK, SIZE, draw, fromRows } from "./picture.ts";
import { compress, findRuns } from "./rle.ts";
import type { Run } from "./rle.ts";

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

function formatRun(run: Run) {
  return `(${run.color === BLACK ? "黒" : "白"},${run.count})`;
}

function report(title: string, picture: Uint8Array) {
  console.log(title);
  console.log(draw(picture));
  console.log(`そのままの大きさ: ${picture.length} バイト`);

  console.log("1 行ずつ左から読み、同じ色の続きを 1 組(色,個数)にする");
  for (let y = 0; y < SIZE; y++) {
    console.log(`  ${y + 1} 行目: ${findRuns(picture, y).map(formatRun).join(" ")}`);
  }
  const compressed = compress(picture);
  console.log(`圧縮した大きさ: ${compressed.length / 2} 組、${compressed.length} バイト`);
}

report("元の絵", original);
