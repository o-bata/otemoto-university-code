import type { Board } from "./board.ts";

export function applyMask(board: Board, maskNumber: 0 | 1) {
  let flipped = 0;
  board.forEach((row, y) => row.forEach((cell, x) => {
    if (cell.role !== "データ") return;
    const invert = maskNumber === 0 ? (x + y) % 2 === 0 : y % 2 === 0;
    if (invert) {
      cell.dark = !cell.dark;
      flipped++;
    }
  }));
  return flipped;
}
