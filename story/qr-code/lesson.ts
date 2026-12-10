import { bitRows, wordBits, type Lesson } from "./display.ts";
import { numericBits, dataWords } from "./numeric.ts";
import { correctionWords, compareWords } from "./checks.ts";

const digits = "314159";

export function buildLesson(): Lesson {
  const lines = [`入力: ${digits}（${digits.length} 桁）`];
  const bits = numericBits(digits);
  lines.push(`ビット列: ${bits}（${bits.length} ビット）`);
  const data = dataWords(bits);
  lines.push(`データ: ${data.length} 個（${data.length * 8} ビット） ${data.join(" ")}`);
  const correction = correctionWords(data);
  const words = [...data, ...correction];
  lines.push(`誤り訂正: ${correction.length} 個 ${correction.join(" ")}`);
  lines.push(`符号語: ${words.length} 個（${words.length * 8} ビット）`, compareWords(digits, words));
  return { lines, rows: bitRows(wordBits(words)), quietZone: 0 };
}
