import type { Board } from "./board.ts";

export function placeData(board: Board, bits: string) {
  let placed = 0;
  let upwards = true;
  for (let right = 20; right > 0; right -= 2) {
    if (right === 6) right--; // 縦のタイミングパターンをまたぐ。
    for (let row = 0; row < 21; row++) {
      const y = upwards ? 20 - row : row;
      for (const x of [right, right - 1]) {
        const cell = board[y]![x]!;
        if (cell.role !== "空き") continue;
        cell.dark = bits[placed] === "1";
        cell.role = "データ";
        placed++;
      }
    }
    upwards = !upwards;
  }
  if (placed !== bits.length || placed !== 208) {
    throw new Error(`データの場所 ${placed} マスと符号語 ${bits.length} ビットを確認してください`);
  }
  return placed;
}
