import { readQuery, typeA } from "./message.ts";

export function handleQuery(message: Buffer): Buffer | undefined {
  const query = readQuery(message);
  if (query === undefined) {
    console.log(`  [サーバー] ${message.length} バイト受け取ったが、問い合わせとして読めないので答えない`);
    return undefined;
  }
  const typeName = query.type === typeA ? "A" : String(query.type);
  console.log(`  [サーバー] 問い合わせを読んだ: ID ${query.id}、名前 ${query.name}、種類 ${typeName}`);
  console.log("  [サーバー] まだ答えを作れないので答えない");
  return undefined;
}
