import { drawRow } from "./screen.ts";
import { glyphOf, lookUpCmap, type Font } from "./font.ts";
import { regularFont } from "./regular.ts";

const text = "あいあ";

console.log(`文字列: ${text}`);
show(regularFont);

function show(font: Font) {
  const lookups = lookUpCmap(font, text);
  const cells = lookups.map((lookup) => glyphOf(font, lookup.glyphId));
  console.log();
  console.log(font.name);
  console.log(drawRow(cells));
  console.log(`文字 → 字形の番号: ${lookups.map((lookup) => `${lookup.char}→${lookup.glyphId}`).join(" ")}`);
  return cells;
}
