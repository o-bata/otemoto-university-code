import { BLACK, SIZE, countDifferences, draw, fromRows, rotateRight } from "./picture.ts";
import { compress, decompress, findRuns } from "./rle.ts";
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

// 展開した絵が、圧縮する前の絵と全画素で一致するかを確かめる
function checkRestored(before: Uint8Array, restored: Uint8Array) {
  if (restored.length !== before.length) {
    console.log(`展開して照合: 展開した絵は ${restored.length} 画素で、圧縮する前の ${before.length} 画素と数が違う`);
    return;
  }
  const differences = countDifferences(before, restored);
  if (differences === 0) {
    console.log(`展開して照合: ${restored.length} 画素すべて、圧縮する前の絵と一致した`);
    return;
  }
  console.log(`展開して照合: ${restored.length} 画素のうち ${differences} 画素が、圧縮する前の絵と違う。展開した絵:`);
  console.log(draw(restored));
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
  checkRestored(picture, decompress(compressed));
}

report("元の絵", original);
console.log("");
report("元の絵を右に 90 度回した絵", rotateRight(original));
