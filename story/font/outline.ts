import type { Dots } from "./screen.ts";
import { ASCENT, DOT, type Contour } from "./truetype.ts";

// 描く点 1 つを、1 辺が DOT の正方形の輪郭にする。y はベースラインから上に数える
export function outlineOf(dots: Dots) {
  const contours: Contour[] = [];
  dots.forEach((line, row) => {
    [...line].forEach((dot, column) => {
      if (dot !== "#") return;
      const left = column * DOT;
      const right = left + DOT;
      const top = ASCENT - row * DOT;
      const bottom = top - DOT;
      contours.push([[left, bottom], [left, top], [right, top], [right, bottom]]);
    });
  });
  return contours;
}
