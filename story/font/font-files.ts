import { glyphOf, type Font } from "./font.ts";
import { regularFont } from "./regular.ts";
import { boldFont } from "./bold.ts";
import { outlineOf } from "./outline.ts";
import { buildTrueType } from "./truetype.ts";

export const fontFiles: readonly { path: string; postScriptName: string; font: Font }[] = [
  { path: "out/regular.ttf", postScriptName: "OtemotoFontRegular", font: regularFont },
  { path: "out/bold.ttf", postScriptName: "OtemotoFontBold", font: boldFont },
];

export function buildFontFile({ postScriptName, font }: (typeof fontFiles)[number]) {
  const ids = Object.keys(font.glyphs).map(Number);
  const glyphs = new Map(ids.map((id) => [id, outlineOf(glyphOf(font, id))]));
  return { glyphs, ...buildTrueType({ postScriptName, glyphs, cmap: font.cmap }) };
}
