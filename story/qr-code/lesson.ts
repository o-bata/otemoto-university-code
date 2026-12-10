import { type Lesson } from "./display.ts";

const digits = "314159";

export function buildLesson(): Lesson {
  const lines = [`入力: ${digits}（${digits.length} 桁）`];
  lines.push("盤面: 21×21 マス");
  const rows = Array.from({ length: 21 }, () => Array<boolean>(21).fill(false));
  return { lines, rows, quietZone: 0 };
}
