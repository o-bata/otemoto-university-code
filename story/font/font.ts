import { checkDots, type Dots } from "./screen.ts";

export type Font = {
  name: string;
  glyphs: Record<number, Dots>;
};

export function glyphOf(font: Font, glyphId: number) {
  const dots = font.glyphs[glyphId];
  if (dots === undefined) {
    throw new Error(`${font.name}に字形 ${glyphId} が無い`);
  }
  checkDots(`${font.name}の字形 ${glyphId}`, dots);
  return dots;
}
