export type Lesson = { lines: string[]; rows: boolean[][]; quietZone: number };

export function bitRows(bits: string) {
  const rows: boolean[][] = [];
  for (let start = 0; start < bits.length; start += 8) {
    rows.push(Array.from(bits.slice(start, start + 8), bit => bit === "1"));
  }
  return rows;
}

export function wordBits(words: number[]) {
  return words.map(word => word.toString(2).padStart(8, "0")).join("");
}

export function boardRows(board: { dark: boolean }[][]) {
  return board.map(row => row.map(cell => cell.dark));
}
