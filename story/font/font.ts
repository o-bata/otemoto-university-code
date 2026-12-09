import { checkDots, type Dots } from "./screen.ts";

export type Font = {
  name: string;
  glyphs: Record<number, Dots>;
  cmap: Record<string, number>;
};

export type Lookup = { char: string; glyphId: number };

export function lookUpCmap(font: Font, text: string): Lookup[] {
  return [...text].map((char) => {
    const glyphId = font.cmap[char];
    if (glyphId === undefined) {
      throw new Error(`「${char}」は${font.name}の cmap に無い`);
    }
    return { char, glyphId };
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
