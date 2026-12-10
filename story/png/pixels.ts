import { deflateSync } from "node:zlib";

export function compressRows(rgb: Buffer, width: number, height: number) {
  const rowBytes = width * 3;
  const rows = Buffer.alloc(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    // 行の先頭に 0 (フィルタなし) を残し、その次から RGB を並べる。
    const start = y * (1 + rowBytes);
    rgb.copy(rows, start + 1, y * rowBytes, (y + 1) * rowBytes);
  }
  return { rowLength: rows.length, compressed: deflateSync(rows) };
}
