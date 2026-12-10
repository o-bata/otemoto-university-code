import { bitRows, wordBits, type Lesson } from "./display.ts";
import { numericBits, dataWords } from "./numeric.ts";

const digits = "314159";

export function buildLesson(): Lesson {
  const lines = [`入力: ${digits}（${digits.length} 桁）`];
  const bits = numericBits(digits);
  lines.push(`ビット列: ${bits}（${bits.length} ビット）`);
  const data = dataWords(bits);
  lines.push(`データ: ${data.length} 個（${data.length * 8} ビット） ${data.join(" ")}`);
  return { lines, rows: bitRows(wordBits(data)), quietZone: 0 };
}
