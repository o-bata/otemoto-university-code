import type { Board } from "./board.ts";

// 下位ビットから順に、形式情報の 2 つの写しを同じ番号でたどる。
function forEachFormatCell(visit: (x: number, y: number, bit: number) => void) {
  for (let bit = 0; bit < 15; bit++) {
    if (bit < 6) visit(8, bit, bit);
    else if (bit < 8) visit(8, bit + 1, bit);
    else if (bit === 8) visit(7, 8, bit);
    else visit(14 - bit, 8, bit);

    if (bit < 8) visit(20 - bit, 8, bit);
    else visit(8, bit + 6, bit);
  }
}

export function addPatterns(board: Board) {
  for (let i = 8; i <= 12; i++) {
    const dark = i % 2 === 0;
    board[6]![i] = { dark, role: "機能" };
    board[i]![6] = { dark, role: "機能" };
  }
  board[13]![8] = { dark: true, role: "機能" };
  forEachFormatCell((x, y) => {
    board[y]![x] = { dark: false, role: "機能" };
  });
}

export function writeFormat(board: Board, format: number) {
  forEachFormatCell((x, y, bit) => {
    board[y]![x]!.dark = ((format >>> bit) & 1) === 1;
  });
}
