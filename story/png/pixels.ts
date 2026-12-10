import { deflateSync, inflateSync } from "node:zlib";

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

export function readPixels(compressed: Buffer, width: number, height: number): Buffer {
  const rows = inflateSync(compressed);
  const rowBytes = width * 3;
  if (rows.length !== height * (1 + rowBytes)) throw new Error("展開した行の長さが違います");
  const rgb = Buffer.alloc(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const start = y * (1 + rowBytes);
    if (rows[start] !== 0) throw new Error("行のフィルタが 0 ではありません");
    rows.copy(rgb, y * rowBytes, start + 1, start + 1 + rowBytes);
  }
  return rgb;
}
