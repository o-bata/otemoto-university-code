import { drawRow } from "./screen.ts";
import { glyphOf, lookUpCmap, type Font } from "./font.ts";
import { regularFont } from "./regular.ts";
import { boldFont } from "./bold.ts";

const text = "あいあう";

console.log(`文字列: ${text}`);
const regularCells = show(regularFont);
const boldCells = show(boldFont);

const changed = regularCells.filter((dots, i) => dots.join() !== boldCells[i]?.join());
console.log();
console.log(`同じ文字列を 2 つの書体で描いた。見た目が違うマス: ${regularCells.length} 個中 ${changed.length} 個`);

function show(font: Font) {
  const lookups = lookUpCmap(font, text);
  const cells = lookups.map((lookup) => glyphOf(font, lookup.glyphId));
  console.log();
  console.log(font.name);
  console.log(drawRow(cells));
  console.log(`文字 → 字形の番号: ${lookups.map((lookup) => `${lookup.char}→${lookup.glyphId}${lookup.missing ? "(表に無い)" : ""}`).join(" ")}`);
  return cells;
}
