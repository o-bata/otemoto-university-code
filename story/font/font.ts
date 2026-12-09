import { checkDots, type Dots } from "./screen.ts";

export type Font = {
  name: string;
  glyphs: Record<number, Dots>;
  cmap: Record<string, number>;
};

// 実際のフォントと同じく、字形 0 を表に無い文字の代わりにする
export const MISSING_GLYPH_ID = 0;

export type Lookup = { char: string; glyphId: number; missing: boolean };

export function lookUpCmap(font: Font, text: string): Lookup[] {
  return [...text].map((char) => {
    const glyphId = font.cmap[char];
    if (glyphId === undefined) {
      return { char, glyphId: MISSING_GLYPH_ID, missing: true };
    }
    return { char, glyphId, missing: false };
  });
}

export function glyphOf(font: Font, glyphId: number) {
  const dots = font.glyphs[glyphId];
  if (dots === undefined) {
    throw new Error(`${font.name}に字形 ${glyphId} が無い`);
  }
  checkDots(`${font.name}の字形 ${glyphId}`, dots);
  return dots;
}
