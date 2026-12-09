import { readQuery, typeA, writeResponse } from "./message.ts";

const fixedAddress = "192.0.2.10";

export function handleQuery(message: Buffer): Buffer | undefined {
  const query = readQuery(message);
  if (query === undefined) {
    console.log(`  [サーバー] ${message.length} バイト受け取ったが、問い合わせとして読めないので答えない`);
    return undefined;
  }
  const typeName = query.type === typeA ? "A" : String(query.type);
  console.log(`  [サーバー] 問い合わせを読んだ: ID ${query.id}、名前 ${query.name}、種類 ${typeName}`);
  console.log(`  [サーバー] ${fixedAddress} を返す`);
  return writeResponse(query, fixedAddress);
}
