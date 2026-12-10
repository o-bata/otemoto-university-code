import { crc32 } from "node:zlib";
import { signature } from "./png.ts";

export function readChunks(file: Buffer) {
  if (!file.subarray(0, 8).equals(signature)) throw new Error("PNG の先頭の印が違います");
  const chunks = [];
  let offset = 8;
  for (const type of ["IHDR", "IDAT", "IEND"]) {
    if (offset + 12 > file.length) throw new Error(`${type} のチャンクが足りません`);
    const length = file.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (end + 4 > file.length) throw new Error(`${type} の末尾がありません`);
    if (file.toString("latin1", offset + 4, offset + 8) !== type) {
      throw new Error(`${type} が見つかりません`);
    }
    const data = file.subarray(offset + 8, end);
    const recorded = file.readUInt32BE(end);
    const calculated = crc32(file.subarray(offset + 4, end));
    chunks.push({ type, offset, data, recorded, calculated });
    offset = end + 4;
  }
  if (offset !== file.length) throw new Error("IEND の後にデータがあります");
  return chunks;
}
