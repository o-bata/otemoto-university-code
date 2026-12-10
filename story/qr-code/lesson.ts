import { bitRows, type Lesson } from "./display.ts";
import { numericBits } from "./numeric.ts";

const digits = "314159";

export function buildLesson(): Lesson {
  const lines = [`入力: ${digits}（${digits.length} 桁）`];
  const bits = numericBits(digits);
  lines.push(`ビット列: ${bits}（${bits.length} ビット）`);
  return { lines, rows: bitRows(bits), quietZone: 0 };
}
