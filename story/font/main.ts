import { drawRow } from "./screen.ts";
import { glyphOf } from "./font.ts";
import { regularFont } from "./regular.ts";

console.log(`${regularFont.name}の字形 1`);
console.log(drawRow([glyphOf(regularFont, 1)]));
