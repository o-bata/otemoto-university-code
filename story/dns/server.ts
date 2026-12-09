import { readQuery, typeA, writeResponse } from "./message.ts";
import { records } from "./records.ts";

export function handleQuery(message: Buffer): Buffer | undefined {
  const query = readQuery(message);
  if (query === undefined) {
    console.log(`  [サーバー] ${message.length} バイト受け取ったが、問い合わせとして読めないので答えない`);
    return undefined;
  }
  const typeName = query.type === typeA ? "A" : String(query.type);
  console.log(`  [サーバー] 問い合わせを読んだ: ID ${query.id}、名前 ${query.name}、種類 ${typeName}`);
  // DNS は名前の大文字と小文字を区別しない
  const name = query.name.toLowerCase();
  const address = records.get(name);
  if (address === undefined) {
    console.log(`  [サーバー] 表に ${name} が無いので NXDOMAIN を返す`);
    return writeResponse(query, undefined);
  }
  console.log(`  [サーバー] 表で ${name} を引いた: ${address} を返す`);
  return writeResponse(query, address);
}
