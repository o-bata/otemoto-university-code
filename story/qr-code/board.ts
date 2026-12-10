export type Cell = { dark: boolean; role: "空き" | "機能" | "データ" };
export type Board = Cell[][];

export function cornerBoard() {
  const board: Board = Array.from({ length: 21 }, () =>
    Array.from({ length: 21 }, () => ({ dark: false, role: "空き" })));
  for (const [cx, cy] of [[3, 3], [17, 3], [3, 17]] as const) {
    for (let y = Math.max(0, cy - 4); y <= Math.min(20, cy + 4); y++) {
      for (let x = Math.max(0, cx - 4); x <= Math.min(20, cx + 4); x++) {
        const distance = Math.max(Math.abs(x - cx), Math.abs(y - cy));
        // 中心の 3×3 と、その外側の黒い枠。距離 4 は白い分離帯。
        board[y]![x] = { dark: distance <= 1 || distance === 3, role: "機能" };
      }
    }
  }
  return board;
}

export function boardCounts(board: Board) {
  const cells = board.flat();
  const dark = cells.filter(cell => cell.dark).length;
  const fixed = cells.filter(cell => cell.role === "機能").length;
  const empty = cells.filter(cell => cell.role === "空き").length;
  return `盤面: 黒 ${dark} マス、機能 ${fixed} マス、空き ${empty} マス`;
}
