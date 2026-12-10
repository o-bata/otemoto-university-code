import { boardRows, wordBits, type Lesson } from "./display.ts";
import { numericBits, dataWords } from "./numeric.ts";
import { correctionWords, compareWords } from "./checks.ts";
import { cornerBoard, boardCounts } from "./board.ts";
import { addPatterns } from "./patterns.ts";
import { placeData } from "./place.ts";
import { applyMask } from "./mask.ts";

const digits = "314159";
const maskNumber = 0;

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
  const board = cornerBoard();
  addPatterns(board);
  const stream = wordBits(words);
  const placed = placeData(board, stream);
  lines.push(`配置: ${placed}/${stream.length} ビット`);
  const flipped = applyMask(board, maskNumber);
  lines.push(`マスク ${maskNumber}: ${flipped} マス反転`);
  lines.push(boardCounts(board));
  return { lines, rows: boardRows(board), quietZone: 0 };
}
