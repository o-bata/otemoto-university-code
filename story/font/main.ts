import { mkdirSync, writeFileSync } from "node:fs";
import { drawRow } from "./screen.ts";
import { glyphOf, lookUpCmap, type Font } from "./font.ts";
import { regularFont } from "./regular.ts";
import { boldFont } from "./bold.ts";
import { buildFontFile, fontFiles } from "./font-files.ts";

const text = "あいあう";

console.log(`文字列: ${text}`);
const regularCells = show(regularFont);
const boldCells = show(boldFont);

const changed = regularCells.filter((dots, i) => dots.join() !== boldCells[i]?.join());
console.log();
console.log(`同じ文字列を 2 つの書体で描いた。見た目が違うマス: ${regularCells.length} 個中 ${changed.length} 個`);

// 片方の書体で止まったときに、もう片方のファイルだけが新しくならないよう、両方を作り終えてから書く。
// 端末に描かない文字の cmap の行も、指す字形があるかを確かめる
const built = fontFiles.map((fontFile) => {
  Object.values(fontFile.font.cmap).forEach((glyphId) => glyphOf(fontFile.font, glyphId));
  const file = buildFontFile(fontFile);
  const dotCount = [...file.glyphs.keys()].map((id) => glyphOf(fontFile.font, id).join("").replaceAll(".", "").length).reduce((a, b) => a + b, 0);
  const contourCount = [...file.glyphs.values()].map((contours) => contours.length).reduce((a, b) => a + b, 0);
  return { ...fontFile, file, dotCount, contourCount };
});
for (const { path, file } of built) {
  const url = new URL(path, import.meta.url);
  mkdirSync(new URL(".", url), { recursive: true });
  writeFileSync(url, file.bytes);
}

console.log();
console.log("フォントファイルを story/font/out/ に書いた");
for (const { path, font, file, dotCount, contourCount } of built) {
  console.log(`${font.name}: ${path.replace("out/", "")} ${file.bytes.length} バイト。字形 ${file.glyphs.size} 個、点 ${dotCount} 個 → 正方形の輪郭 ${contourCount} 個`);
}
console.log(`入れた表: ${[...new Set(built.flatMap(({ file }) => file.tableTags))].join(" ")}`);

function show(font: Font) {
  const lookups = lookUpCmap(font, text);
  const cells = lookups.map((lookup) => glyphOf(font, lookup.glyphId));
  console.log();
  console.log(font.name);
  console.log(drawRow(cells));
  console.log(`文字 → 字形の番号: ${lookups.map((lookup) => `${lookup.char}→${lookup.glyphId}${lookup.missing ? "(表に無い)" : ""}`).join(" ")}`);
  return cells;
}
